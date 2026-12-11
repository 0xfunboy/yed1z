import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { SaxesParser } from 'saxes';
import { MAX_BINARY_ATTACHMENT_BYTES } from './shared/attachment-formats.ts';
import { AppError, assert } from './util.ts';

const execute = promisify(execFile);
const MAX_EXTRACTED_BYTES = 1024 * 1024;
const WORD_NAMESPACES = new Set([
    'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    'http://purl.oclc.org/ooxml/wordprocessingml/main',
]);
let conversions = 0;

const unavailable = () => new AppError(503, 'ATTACHMENT_DOCUMENT_UNAVAILABLE',
    'Estrazione dei documenti non disponibile sul coordinator.');
const invalid = (format: 'pdf' | 'docx') => new AppError(422, 'ATTACHMENT_DOCUMENT',
    format === 'pdf' ? 'PDF non leggibile. Controlla che il file sia integro e senza password.'
        : 'Documento DOCX non leggibile. Controlla che il file sia integro e senza password.');
const tooMuchText = () => new AppError(413, 'ATTACHMENT_DOCUMENT_LIMIT',
    'Il documento supera i limiti di estrazione. Prova con un file più breve.');

async function convert(format: 'pdf' | 'docx', input: Buffer | string, signal?: AbortSignal): Promise<Buffer> {
    signal?.throwIfAborted();
    const program = format === 'pdf' ? 'pdftotext' : 'unzip';
    const inputs = typeof input === 'string' ? ['--ro-bind', input, '/input.docx'] : [
        '--ro-bind-try', '/usr/share/poppler', '/usr/share/poppler',
        '--ro-bind-try', '/usr/share/fonts', '/usr/share/fonts',
        '--ro-bind-try', '/etc/fonts', '/etc/fonts',
    ];
    const args = format === 'pdf' ? ['-enc', 'UTF-8', '-nopgbrk', '-', '-'] : ['-p', '/input.docx', 'word/document.xml'];
    const result = execute('/usr/bin/bwrap', [
        '--die-with-parent', '--unshare-all', '--new-session', '--clearenv',
        '--setenv', 'LANG', 'C.UTF-8',
        '--ro-bind', '/usr/lib', '/usr/lib', '--symlink', 'usr/lib', '/lib',
        '--ro-bind-try', '/usr/lib64', '/usr/lib64', '--symlink', 'usr/lib64', '/lib64',
        '--ro-bind', '/usr/bin/prlimit', '/runtime/prlimit',
        '--ro-bind', '/usr/bin/' + program, '/runtime/' + program,
        ...inputs,
        '--', '/runtime/prlimit', '--as=536870912', '--cpu=8', '--',
        '/runtime/' + program, ...args,
    ], { encoding: 'buffer', timeout: 12_000, killSignal: 'SIGKILL', signal,
        maxBuffer: format === 'pdf' ? MAX_EXTRACTED_BYTES : 4 * MAX_EXTRACTED_BYTES });
    result.child.stdin?.on('error', () => { /* The child may reject the document before reading the whole input. */ });
    result.child.stdin?.end(typeof input === 'string' ? undefined : input);
    try { return (await result).stdout; }
    catch (error) {
        signal?.throwIfAborted();
        const failure = error as NodeJS.ErrnoException & { stderr?: Buffer; killed?: boolean; signal?: string };
        if (failure.code === 'ENOENT' || failure.code === 'EPERM' ||
            /^(?:bwrap|prlimit):/imu.test(failure.stderr?.toString('utf8') ?? '')) throw unavailable();
        if (failure.killed || failure.signal || failure.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw tooMuchText();
        throw invalid(format);
    }
}

function wordText(bytes: Buffer): string {
    const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
        : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
    const text: string[] = [];
    let depth = 0, bodyDepth = 0, runDepth = 0, textDepth = 0, foundBody = false;
    const parser = new SaxesParser({ xmlns: true });
    parser.on('doctype', () => { throw invalid('docx'); });
    parser.on('opentag', tag => {
        depth++;
        const word = WORD_NAMESPACES.has(tag.uri);
        if (depth === 1 && (!word || tag.local !== 'document')) throw invalid('docx');
        if (!word) return;
        if (depth === 2 && tag.local === 'body') {
            if (foundBody) throw invalid('docx');
            foundBody = true;
            bodyDepth = depth;
        } else if (bodyDepth && tag.local === 'r') runDepth = depth;
        else if (runDepth && depth === runDepth + 1) {
            if (tag.local === 't') textDepth = depth;
            if (tag.local === 'tab') text.push('\t');
            if (tag.local === 'br' || tag.local === 'cr') text.push('\n');
        }
    });
    const append = (value: string) => { if (textDepth && textDepth === depth) text.push(value); };
    parser.on('text', append);
    parser.on('cdata', append);
    parser.on('closetag', tag => {
        if (bodyDepth && tag.local === 'p' && WORD_NAMESPACES.has(tag.uri)) text.push('\n');
        if (depth === textDepth) textDepth = 0;
        if (depth === runDepth) runDepth = 0;
        if (depth === bodyDepth) bodyDepth = 0;
        depth--;
    });
    try { parser.write(new TextDecoder(encoding, { fatal: true }).decode(bytes)).close(); }
    catch { throw invalid('docx'); }
    if (!foundBody) throw invalid('docx');
    return text.join('');
}

/** Converts the body to plain text. The original bytes remain the attachment. */
export async function extractAttachmentDocument(bytes: Buffer, format: 'pdf' | 'docx', signal?: AbortSignal): Promise<string> {
    signal?.throwIfAborted();
    assert(bytes.length <= MAX_BINARY_ATTACHMENT_BYTES, 413, 'ATTACHMENT_DOCUMENT_LIMIT', 'Documento oltre 5 MiB.');
    assert(conversions < 4, 429, 'ATTACHMENT_DOCUMENT_BUSY', 'Estrazione documenti occupata. Riprova tra poco.');
    conversions++;
    try {
        let text: string;
        if (format === 'pdf') {
            if (!bytes.subarray(0, 1024).includes('%PDF-')) throw invalid(format);
            text = (await convert(format, bytes, signal)).toString('utf8');
        } else {
            if (bytes.length < 4 || bytes.readUInt32LE(0) !== 0x04034b50) throw invalid(format);
            const directory = await mkdtemp(join(tmpdir(), 'yed1z-docx-'));
            try {
                const file = join(directory, 'content');
                await writeFile(file, bytes, { mode: 0o600 });
                text = wordText(await convert(format, file, signal));
            } finally { await rm(directory, { recursive: true, force: true }); }
        }
        text = text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/gu, '').trim();
        if (Buffer.byteLength(text) > MAX_EXTRACTED_BYTES) throw tooMuchText();
        return text;
    } finally { conversions--; }
}
