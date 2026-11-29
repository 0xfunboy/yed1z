import type { SshAliasPreview, SshImportPreview } from './workbench-types.ts';
import { assert } from './util.ts';

const identifier = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,249}$/u;
const host = /^[a-zA-Z0-9_][a-zA-Z0-9_.:-]{0,249}$/u;
/** Parse metadata only. Uploaded SSH configuration is never written to disk,
 * passed to ssh -F, expanded, included, or executed. */
export function previewSshImport(text: unknown): SshImportPreview {
    assert(typeof text === 'string' && Buffer.byteLength(text) <= 128000 && !text.includes('\0'),400,'SSH_IMPORT','Configurazione SSH testuale fino a 128 KB richiesta.');
    assert(!text.includes('PRIVATE KEY-----'),400,'SSH_IMPORT_KEY','Importa soltanto il file config SSH, senza chiavi private.');
    const result: SshImportPreview = {aliases:[],diagnostics:[]};
    const blocks: {patterns:string[]; values:Map<string,string>; diagnostics:string[]}[] = [];
    let current = {patterns:['*'],values:new Map<string,string>(),diagnostics:[] as string[]}; blocks.push(current);
    for (const raw of text.split(/\r?\n/u)) {
        const line = raw.trim(); if (!line || line.startsWith('#')) continue;
        const match = /^(\S+?)(?:\s*=\s*|\s+)(.*?)\s*$/u.exec(line);
        if (!match) { result.diagnostics.push('Una riga non è interpretabile; verifica il file originale.'); continue; }
        const keyword = match[1].toLowerCase(), value = match[2].replace(/\s+#.*$/u,'').trim();
        if (keyword === 'host') {
            const patterns = value.split(/\s+/u); current = {patterns,values:new Map(),diagnostics:[]}; blocks.push(current);
        } else if (keyword === 'match') {
            result.diagnostics.push('Match non importato: le condizioni devono essere configurate dall’operatore sul coordinator.');
            current = {patterns:[],values:new Map(),diagnostics:[]}; blocks.push(current);
        } else if (keyword === 'include') {
            result.diagnostics.push('Include non espanso: importa separatamente il file incluso.');
        } else if (keyword === 'proxycommand' || keyword === 'localcommand' || keyword === 'remotecommand') {
            current.diagnostics.push(keyword + ' non importato né eseguito; richiede configurazione fidata sul coordinator.');
        } else if (['hostname','user','port','identityfile','proxyjump'].includes(keyword)) {
            if (!current.values.has(keyword)) current.values.set(keyword,value.replace(/^"(.*)"$/u,'$1'));
        }
    }
    const aliases = [...new Set(blocks.flatMap(block=>block.patterns).filter(pattern=>identifier.test(pattern)))];
    assert(aliases.length <= 256,400,'SSH_IMPORT','Al massimo 256 alias per importazione.');
    function applies(pattern: string, alias: string): boolean {
        if (!/^[a-zA-Z0-9_.*?!-]+$/u.test(pattern)) return false;
        return new RegExp('^'+pattern.replace(/[.+^${}()|[\]\\]/gu,'\\$&').replace(/\*/gu,'.*').replace(/\?/gu,'.')+'$','iu').test(alias);
    }
    for (const alias of aliases) {
        const values = new Map<string,string>(), diagnostics:string[] = [];
        for (const block of blocks) {
            if (block.patterns.some(pattern=>pattern.startsWith('!') && applies(pattern.slice(1),alias)) || !block.patterns.some(pattern=>!pattern.startsWith('!') && applies(pattern,alias))) continue;
            for (const [key,value] of block.values) if (!values.has(key)) values.set(key,value);
            diagnostics.push(...block.diagnostics);
        }
        const hostname = values.get('hostname') || alias, username = values.get('user'), rawPort = values.get('port'), proxyJump = values.get('proxyjump');
        const valid = host.test(hostname) && (!username || identifier.test(username)) && (!rawPort || /^\d{1,5}$/u.test(rawPort) && Number(rawPort)>0 && Number(rawPort)<=65535);
        if (!valid) diagnostics.push('Host, utente o porta richiedono verifica manuale; nessuna espansione di variabili è eseguita.');
        if (proxyJump) diagnostics.push('ProxyJump richiede un alias già configurato e verificato sul coordinator.');
        const item: SshAliasPreview = {alias,hostname:host.test(hostname)?hostname:undefined,username:username && identifier.test(username)?username:undefined,
            port:rawPort && /^\d{1,5}$/u.test(rawPort)?Number(rawPort):undefined,identityConfigured:values.has('identityfile'),
            supported:valid && diagnostics.length===0,diagnostics};
        if (proxyJump && /^[a-zA-Z0-9_.@,:-]{1,250}$/u.test(proxyJump)) item.proxyJump=proxyJump;
        result.aliases.push(item);
    }
    result.diagnostics = [...new Set(result.diagnostics)];
    return result;
}
