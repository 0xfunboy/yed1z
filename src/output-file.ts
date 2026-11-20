import path from 'node:path';
import { Buffer } from 'node:buffer';
import { AppError } from './util.ts';

export const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
export const MAX_DELIVERY_BYTES = 16 * 1024 * 1024;
export const MAX_DELIVERY_FILES = 256;

export interface OutputFile {
    path: string;
    sha256: string;
    content: string;
    encoding?: 'base64';
}

const binaryTypes: Record<string, string> = {
    '.pdf': 'application/pdf', '.zip': 'application/zip', '.gz': 'application/gzip',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.odt': 'application/vnd.oasis.opendocument.text', '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
    '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4',
};
const textTypes: Record<string, string> = {
    '.csv': 'text/csv', '.md': 'text/markdown', '.html': 'text/html', '.json': 'application/json',
    '.svg': 'image/svg+xml', '.xml': 'application/xml', '.css': 'text/css',
};
export function outputMime(name: string, binary: boolean): string {
    const ext = path.extname(name).toLowerCase();
    return binary ? binaryTypes[ext] ?? 'application/octet-stream' : (textTypes[ext] ?? 'text/plain') + '; charset=utf-8';
}

export function describeOutput(name: string, bytes: Buffer, sha256: string): OutputFile {
    const extension = path.extname(name).toLowerCase();
    const zipDocument = ['.docx', '.xlsx', '.pptx', '.odt', '.ods'].includes(extension);
    if ((extension === '.pdf' && !bytes.subarray(0, 1024).includes('%PDF-'))
        || (zipDocument && !bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4])))
        || (extension === '.png' && !bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])))) {
        throw new AppError(409, 'DELIVERY_FORMAT', 'Il contenuto non ha la firma del formato richiesto: ' + name);
    }
    if (!binaryTypes[extension]) {
        let text: string | undefined;
        try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { /* Raw bytes are preserved below. */ }
        if (text !== undefined && !/[\u0000-\u0008\u000e-\u001f]/u.test(text)) return { path: name, sha256, content: text };
    }
    return { path: name, sha256, content: bytes.toString('base64'), encoding: 'base64' };
}

export function decodeOutput(content: string, encoding?: 'base64'): Buffer {
    // Node accepts truncated and noncanonical Base64. Refuse ambiguous wire representations.
    if (encoding === 'base64' && (content.length > 4 * Math.ceil(MAX_OUTPUT_BYTES / 3) || content.length % 4)) {
        throw new AppError(413, 'DELIVERY_LIMIT', 'Il file supera il limite per documento oppure contiene dati incompleti.');
    }
    const bytes = Buffer.from(content, encoding ?? 'utf8');
    if (bytes.length > MAX_OUTPUT_BYTES) throw new AppError(413, 'DELIVERY_LIMIT', 'Il limite per documento è 8 MiB.');
    if (encoding === 'base64' && bytes.toString('base64') !== content) throw new AppError(409, 'DELIVERY_INTEGRITY', 'Rappresentazione binaria del documento non valida.');
    return bytes;
}
