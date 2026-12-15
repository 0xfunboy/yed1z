import type { Artifact } from '../contracts.ts';

export const MAX_TEXT_ATTACHMENT_BYTES = 1024 * 1024;
export const MAX_BINARY_ATTACHMENT_BYTES = 5 * MAX_TEXT_ATTACHMENT_BYTES;
// Includes base64 and the small JSON envelope. File limits still apply after decoding.
export const MAX_ATTACHMENT_REQUEST_BYTES = 7 * MAX_TEXT_ATTACHMENT_BYTES;

export const ATTACHMENT_BINARY_MIME = {
    pdf: 'application/pdf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
} as const;

export function attachmentExtension(name: string): string {
    const dot = name.lastIndexOf('.');
    return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

export function binaryAttachmentMime(name: string): string | undefined {
    const extension = attachmentExtension(name);
    if (Object.hasOwn(ATTACHMENT_BINARY_MIME, extension))
        return ATTACHMENT_BINARY_MIME[extension as keyof typeof ATTACHMENT_BINARY_MIME];
}

export const ATTACHMENT_ACCEPT = [
    '.txt', '.md', '.markdown', '.mdx', '.rst', '.json', '.jsonl', '.csv', '.tsv', '.xml', '.html',
    '.ts', '.tsx', '.js', '.jsx', '.css', '.py', '.go', '.rs', '.yaml', '.yml', '.toml', '.ini', '.log',
    'text/*', 'application/json', 'application/xml',
    ...Object.keys(ATTACHMENT_BINARY_MIME).map(extension => '.' + extension),
    ...new Set(Object.values(ATTACHMENT_BINARY_MIME)),
].join(',');

export function canonicalBase64Bytes(content: string, limit: number): number | undefined {
    if (!content || content.length > Math.ceil(limit / 3) * 4 || content.length % 4 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) return;
    const bytes = content.length / 4 * 3 - (content.endsWith('==') ? 2 : content.endsWith('=') ? 1 : 0);
    if (bytes > limit || btoa(atob(content.slice(-4))) !== content.slice(-4)) return;
    return bytes;
}

/** Only a bounded, canonical raster payload can be displayed or saved from Markdown. */
export function rasterBytes(content: string, mime: string, limit = MAX_BINARY_ATTACHMENT_BYTES): number | undefined {
    const bytes = canonicalBase64Bytes(content, limit);
    if (!bytes) return;
    const header = atob(content.slice(0, 24));
    switch (mime) {
        case 'image/png':
            if (bytes >= 33 && header.startsWith('\x89PNG\r\n\x1a\n') && header.slice(12, 16) === 'IHDR') return bytes;
            break;
        case 'image/jpeg':
            if (bytes >= 4 && header.startsWith('\xff\xd8\xff')) return bytes;
            break;
        case 'image/gif':
            if (bytes >= 13 && /^GIF8[79]a/.test(header)) return bytes;
            break;
        case 'image/webp':
            if (bytes >= 16 && header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') return bytes;
    }
}

/** Call after owner/project checks. Legacy files and branch attachments require
 * an actual reference from the transcript. A draft by itself is not evidence. */
export function chatAttachmentVisible(file: Artifact, conversationId: string, referenced: ReadonlySet<string>): boolean {
    if (file.kind !== 'attachment') return false;
    if (file.diffSelection) return file.diffSelection.conversationId === conversationId;
    return file.attachmentScope === 'project' ||
        (file.attachmentScope === 'chat' && file.conversationId === conversationId) || referenced.has(file.id);
}
