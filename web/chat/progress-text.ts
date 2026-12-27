import { renderMarkdown } from '../markdown.ts';
import type { ChatLinks } from './file-links.ts';

type Part = {node: Element; kind: 'heading' | 'short' | 'prose' | 'block'};

// Work with the safe, interactive Markdown nodes. File links, code, emphasis
// and nested lists must survive presentation changes without reparsing HTML.
function lines(document: Document, paragraph: Element): Element[] {
    const result: Element[] = [];
    let line = document.createElement('p');
    function next() {
        if (line.textContent?.trim()) result.push(line);
        line = document.createElement('p');
    }
    for (const child of Array.from(paragraph.childNodes)) {
        if (child.nodeName === 'BR') next();
        else if (child.nodeType === 3 && child.textContent!.includes('\n')) {
            for (const [i, text] of child.textContent!.split('\n').entries()) {
                if (i) next();
                if (text) line.append(text);
            }
        } else line.append(child);
    }
    next();
    return result;
}

function classify(node: Element): Part {
    const text = node.textContent!.trim();
    const paragraph = node.matches('p');
    const heading = node.matches('h2,h3,h4,h5,h6');
    if (!paragraph && !heading) return {node,kind:'block'};
    if (text.length <= 160 && !/[.!?…。！？][”’»"')\]]*$/u.test(text)) {
        if (heading) return {node,kind:'heading'};
        const bold = node.firstElementChild;
        if (bold?.matches('strong') && node.childElementCount === 1 && bold.textContent!.trim() === text)
            return {node:bold,kind:'heading'};
        // Unmarked titles need a neighbouring title. A soft wrap alone
        // does not turn a sentence into bullets.
        if (!bold && /^\p{Lu}/u.test(text) && !/[,;:、，：]$/u.test(text) &&
            text.length <= 90 && text.split(/\s+/u).length <= 9) return {node,kind:'short'};
    }
    return {node,kind:paragraph ? 'prose' : 'block'};
}

export function progressBlocks(document: Document, text: string, links?: ChatLinks): Element[] {
    const result: Element[] = [];
    for (const block of renderMarkdown(document,text,undefined,links).children) {
        if (block.matches('hr') || !block.textContent?.trim()) continue;
        if (block.matches('p')) result.push(...lines(document,block));
        else result.push(block);
    }
    return result;
}

// Keep paragraph breaks predictable while a turn grows. Only start a new
// paragraph at a sentence boundary, never inside a link or a code span.
const paragraphLength = 320;
const sentences = new Intl.Segmenter(undefined,{granularity:'sentence'});

function prose(document: Document, parts: Element[]): Element[] {
    const result: Element[] = [];
    let paragraph = document.createElement('p');
    let length = 0;
    function flush() {
        if (length) result.push(paragraph);
        paragraph = document.createElement('p');
        length = 0;
    }
    for (const part of parts) {
        const size = part.textContent!.length;
        if (length && length + 1 + size > paragraphLength) flush();
        if (length) {
            paragraph.append(' ');
            length++;
        }
        for (const child of Array.from(part.childNodes)) {
            const text = child.textContent!;
            if (size <= paragraphLength || child.nodeType !== 3) {
                paragraph.append(child);
                length += text.length;
                continue;
            }
            for (const {segment,index} of sentences.segment(text)) {
                if (index && length + segment.length > paragraphLength) flush();
                paragraph.append(segment);
                length += segment.length;
            }
        }
    }
    if (length) result.push(paragraph);
    return result;
}

export function formatProgress(document: Document, blocks: Element[]): Element[] {
    const parts = blocks.map(classify);
    const title = (part?: Part) => part?.kind === 'heading' || part?.kind === 'short';
    for (const [i,part] of parts.entries()) {
        if (part.kind === 'short' && !title(parts[i-1]) && !title(parts[i+1])) part.kind = 'prose';
    }
    const result: Element[] = [];
    for (let i=0; i<parts.length;) {
        const first = parts[i++]!;
        if (first.kind === 'block') {
            result.push(first.node);
            continue;
        }
        const group = [first.node];
        if (first.kind === 'prose') {
            while (parts[i]?.kind === 'prose') group.push(parts[i++]!.node);
            result.push(...prose(document,group));
            continue;
        }
        while (title(parts[i])) {
            const node = parts[i++]!.node;
            if (!node.isEqualNode(group.at(-1)!)) group.push(node);
        }
        const single = group.length === 1;
        const body = document.createElement(single ? 'p' : 'ul');
        body.className = single ? 'progress-heading' : 'progress-headings';
        for (const node of group) {
            const target = single ? body : document.createElement('li');
            target.append(...Array.from(node.childNodes));
            if (!single) body.append(target);
        }
        result.push(body);
    }
    return result;
}
