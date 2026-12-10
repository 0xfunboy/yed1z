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
