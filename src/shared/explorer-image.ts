import { attachmentExtension, canonicalBase64Bytes, rasterBytes } from './attachment-formats.ts';

// Keep this independent of upload/model capabilities. SVG and other active
// formats continue through the plain text viewer, never an embedded document.
const formats: Record<string, string> = {
    png: 'image/png', apng: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg',
    gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif',
};

export function explorerImageMime(path: string): string | undefined {
    const ext = attachmentExtension(path);
    return Object.hasOwn(formats, ext) ? formats[ext] : undefined;
}

export const MAX_PREVIEW_BYTES = 8 * 1024 * 1024;
export function explorerImageBytes(content: string, mime: string): number | undefined {
    if (!['image/bmp', 'image/x-icon', 'image/avif'].includes(mime))
        return rasterBytes(content, mime, MAX_PREVIEW_BYTES);
    const bytes = canonicalBase64Bytes(content, MAX_PREVIEW_BYTES);
    if (!bytes || bytes < 20) return;
    const header = atob(content.slice(0, 24));
    if (mime === 'image/bmp' && bytes >= 26 && header.startsWith('BM')) return bytes;
    if (mime === 'image/x-icon' && bytes >= 22 && header.startsWith('\x00\x00\x01\x00') && header.slice(4, 6) !== '\x00\x00') return bytes;
    if (mime === 'image/avif' && header.slice(4, 8) === 'ftyp' && /^avi[fs]$/u.test(header.slice(8, 12))) return bytes;
}
