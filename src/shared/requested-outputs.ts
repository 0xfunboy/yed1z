export function requestedNames(goal: string): string[] {
    // Only names directly following an output directive are requirements. References
    // to examples, assets to read, and tests that must be left alone are inputs.
    const item = /(?:["'\x60]([^"'\x60\n]{1,240})["'\x60]|((?:[a-z]:)?[\p{L}\p{N}_.\/\\-]+\.[a-z0-9]{1,10}|(?:[\p{L}\p{N}_.\/-]+\/)?(?:readme|license|makefile|dockerfile|changelog|procfile)))(?=$|[\s,;+!?)\]:]|\.(?:$|\s))/iuy;
    const separator = /\s*(?:,|;|\band\b|\be\b|\bed\b|\+)\s*/iuy;
    const start = /\b(?:nel solo|nel file|nei file|in the file|files? (?:named|called)|create|crea(?:mi|re)?|genera|prepara|prepare|generate|build and verify|write|scrivi|modify|edit|update|fix|aggiorna|correggi|modifica|consegna|deliver|produce|esporta|export|salva|save)\s+(?:(?:(?:i )?(?:(?:due|tre|quattro|two|three|four|\d{1,3}) )?files?|(?:un |il )(?:nuovo )?file(?: di testo)?|(?:(?:a |an |the )(?:new )?)?(?:(?:UTF-?8|text) )?files?)(?:\s+(?:chiamat[oi]|named|called))?[:=]?\s+)?/giu;
    const out: string[] = [];
    for (const m of goal.matchAll(start)) {
        if (/(?:\bnon|\bsenza|\bdo not|\bdon't|\bnever)\s*$/iu.test(goal.slice(Math.max(0, m.index - 12), m.index))) continue;
        item.lastIndex = m.index + m[0].length;
        const names: string[] = [];
        let end = item.lastIndex;
        for (let token = item.exec(goal); token; token = item.exec(goal)) {
            end = item.lastIndex;
            // In "write 'text' to the file x", the first quoted value is data.
            if (token[1] && !names.length && /^(?:write|scrivi|salva|save)\s+$/iu.test(m[0])) {
                const destination = /^\s+(?:nel file|in the file|(?:to|into) (?:the )?file)\s+/iu.exec(goal.slice(end));
                if (destination) {
                    item.lastIndex = end + destination[0].length;
                    continue;
                }
            }
            names.push((token[1] ?? token[2]!).replace(/^\.\//u,''));
            separator.lastIndex = item.lastIndex;
            if (!separator.test(goal)) break;
            item.lastIndex = separator.lastIndex;
        }
        const folder = destinationFolder(goal.slice(end));
        for (const name of names) out.push(folder && !/[\\\\/]/u.test(name) ? folder+'/'+name : name);
    }
    return [...new Set(out)];
}

/** Require all explicitly named folders without inferring names from prose. */
export function requestedFolders(step: string): string[] {
    const list = /^(?:crea(?:mi)? (?:le )?(?:cartelle|directory)|(?:create|make) (?:the )?(?:folders|directories))\s+(.+?)\s*[.!?]*$/iu.exec(step.trim());
    if (!list) return [];
    const names = list[1]!.split(/\s*(?:,|\+)\s*|\s+(?:e|ed|and)\s+/iu);
    return names.length >= 2 && names.every(name => /^[\p{L}\p{N}_-][\p{L}\p{N}_.-]{0,119}$/u.test(name)) ? names : [];
}

function destinationFolder(text:string) {
    const match = /^\s+(?:(?:nella|dentro la|sotto la|in (?:the )?|under (?:the )?)\s*(?:cartella|directory|folder))\s+(?:["'\x60]([^"'\x60\n]{1,240})["'\x60]|([\p{L}\p{N}_./-]+))/iu.exec(text);
    return (match?.[1] ?? match?.[2])?.replace(/[./]+$/u,'');
}

/** Quantities refer to distinct outputs. Separate explicit folder quotas must
 * each be met, even if an unrelated folder contains enough files in total. */
export function requestedFileCounts(requirements: string) {
    const counts: Record<string,number> = {due:2, two:2, tre:3, three:3, quattro:4, four:4, cinque:5, five:5, sei:6, six:6, sette:7, seven:7, otto:8, eight:8, nove:9, nine:9, dieci:10, ten:10};
    const folders = new Map<string,number>();
    let minimum = 0;
    for (const match of requirements.matchAll(/(?<![\p{L}\p{N}_.-])(\d{1,3}|due|two|tre|three|quattro|four|cinque|five|sei|six|sette|seven|otto|eight|nove|nine|dieci|ten)\s+(?:documenti|documents|files?|reports|relazioni)\b/giu)) {
        const word = match[1]!.toLowerCase();
        const count = counts[word] ?? Number(word);
        const folder = destinationFolder(requirements.slice(match.index+match[0].length));
        if (folder) folders.set(folder,Math.max(count,folders.get(folder) ?? 0));
        else minimum = Math.max(minimum,count);
    }
    return {minimum:Math.max(minimum,[...folders.values()].reduce((a,b)=>a+b,0)),folders};
}
