import { splitRequestSteps } from './request-steps.ts';
import { webSearchQuery } from './web-research.ts';

/** Only unambiguous single operations may be completed directly from the runner's receipt. */
export type WorkspaceLookup = {kind:'list'; directory:string; cursor?:string} | {kind:'find'; query:string} | {kind:'read'; path:string};

function requestText(text:string): string {
    return text.normalize('NFC').trim().replace(/[?!]+$/u,'').trim()
        .replace(/^(?:per favore|please)[, ]+/iu,'').replace(/^(?:puoi|potresti|can you|could you)\s+/iu,'');
}

export function workspaceLookup(text:string): WorkspaceLookup | undefined {
    const value = requestText(text);
    const files = namedWorkspacePaths(value);
    // A request for source text can be answered from the read receipt itself.
    // Analysis and changes continue through the agent loop with those receipts.
    const rawContent = /(?:cosa|che cosa) (?:c['’]è scritto|contiene|dice)|(?:what|show)(?:['’]s| is)? (?:written|inside|in it|the (?:file )?contents)|(?:mostra(?:mi)?|dammi|riporta) (?:il )?contenuto/iu.test(value);
    const bareRead = /^(?:leggi|leggimi|read|open)\s+(?:(?:il|the)\s+file\s+)?[`"']?[^\s`"']+[`"']?[.!?]*$/iu.test(value);
    const otherWork = /\b(?:analizza|spiega|riassumi|confronta|modifica|scrivi|elimina|esegui|analy[sz]e|explain|summari[sz]e|compare|modify|write|delete|run)\b/iu.test(value);
    if (files.length === 1 && (rawContent || bareRead) && !otherWork) return {kind:'read',path:files[0]!};
    const list = /^(?:(?:mi (?:fai|mostri|dai)|fammi|dammi|mostrami|vorrei|voglio)\s+(?:l['’]|un\s+)?(?:elenco|lista)\s+(?:de[il](?:le)?\s+)?|(?:elenca(?:mi)?|mostra(?:mi)?|lista)\s+(?:(?:tutt[ie]|i|le|gli)\s+)*|(?:list|show)(?: me)?\s+(?:(?:all|the)\s+)*|(?:quali|che)\s+)(?:file(?:s)?(?:\s+(?:e|and)\s+(?:cartelle|folders|directories))?|cartelle|folders|directories)(?:\s+(?:ci sono|contiene|vedi))?(?:\s+(?:di|su|in|nel|nella|della|del|on|from|inside)\s+(?:(?:quest[oa]|questo stesso|this|the|our|il|la)\s+)?(?:server|workspace|home|root|cartella|directory|folder|repository|repo))?\s*[.]?$/iu;
    if (list.test(value)) return {kind:'list', directory:'.'};
    const folder = /^(?:elenca(?:mi)?|mostra(?:mi)?|list|show)(?: me)?\s+(?:i |the )?files?\s+(?:in|sotto|nella cartella|in folder)\s+[`"']?([\p{L}\p{N}_.-]+(?:\/[\p{L}\p{N}_.-]+)*)[`"']?$/iu.exec(value);
    if (folder && !folder[1].split('/').includes('..')) return {kind:'list', directory:folder[1]};
    const find = /^(?:dove (?:si trova|trovo|posso trovare)|dov['’]è|where (?:is|can i find)|where['’]s|trova(?:mi)?|(?:cerca|find)(?: me)?)\s+(?:(?:il |the )?file\s+)?[`"']?([\p{L}\p{N}_.-]+\.[\p{L}\p{N}_-]+)[`"']?(?:\s+(?:in|su|on)\s+(?:questo|this|the)\s+(?:server|workspace|repo))?$/iu.exec(value);
    if (find) return {kind:'find',query:find[1]};
}

export function repeatsWorkspaceList(text:string):boolean {
    return /^(?:(?:s[iì]|ok|yes|okay)[, ]+)?(?:fammi|mostrami|dammi|ripeti|show me|repeat)\s+(?:l['’]elenco|la lista|the list)[.]?$/iu.test(requestText(text));
}

export function requestsNextWorkspacePage(text:string):boolean {
    return /^(?:(?:s[iì]|ok|yes)[, ]+)?(?:(?:mostra(?:mi)?|apri|show(?: me)?) (?:la |the )?)?(?:pagina successiva|prossima pagina|next page|continua (?:con )?(?:l['’]elenco|la lista)|continue the list)[.]?$/iu.test(requestText(text));
}

export function asksForToolInventory(text:string):boolean {
    return /^(?:(?:mi serve|vorrei|voglio|fammi|dammi|mostra(?:mi)?)\s+(?:(?:l['’]|un )elenco|la lista)\s+(?:dei|degli)\s+(?:tools?|strumenti)|quali\s+(?:tools?|strumenti)\s+(?:hai|puoi (?:usare|utilizzare)|sono disponibili)|(?:list|show)(?: me)?\s+(?:all |the )?(?:available |your )?tools|what tools (?:do you have|are available|can you use))(?:\s+(?:a tua disposizione|disponibili|qui|in questa chat|here|in this chat))*[.]?$/iu.test(requestText(text));
}

/** Only local clauses can impose local file receipts. An HTTPS path may end
 * in a file extension, and the subject of its page may look like a file too.
 * Preserve independently requested local reads before and after the link. */
export function workspaceReferenceText(text:string): string {
    return splitRequestSteps(text).map(step => {
        const url = step.search(/https?:\/\//iu);
        const local = url < 0 ? step : step.slice(0,url);
        if (webSearchQuery(local)) return '';
        return local;
    }).join('\n');
}

export function namedWorkspacePaths(text:string): string[] {
    const matches = workspaceReferenceText(text).matchAll(/(?:^|[\s"'\x60(])((?:[\p{L}\p{N}_.-]+\/)*[\p{L}\p{N}_.-]+\.(?:[cm]?[jt]sx?|py|go|rs|md|mdx|txt|json|ya?ml|toml|ini|cfg|conf|html|css|sql|sh|java|cpp|h))(?=$|[\s"'\x60)?,;:.!])/giu);
    return [...new Set([...matches].map(match=>match[1].replace(/^\.\//u,'')))];
}

/** A search result only shows matching lines. An independent request to
 * read or analyse the document still needs a read_file receipt. */
export function asksForFileSearch(text:string):boolean {
    const local=workspaceReferenceText(text);
    return /\b(?:search_files|cerca|cercami|trova|trovami|ricerca|search|find|grep)\b/iu.test(local) &&
        !/\b(?:leggi|leggimi|contenuto|analizza|riassumi|esamina|read|contents?|analy[sz]e|summari[sz]e|review)\b/iu.test(local);
}
