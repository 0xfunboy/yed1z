import { attachmentExtension, canonicalBase64Bytes } from './attachment-formats.ts';
import { explorerImageBytes, explorerImageMime, MAX_PREVIEW_BYTES } from './explorer-image.ts';

const formats: Record<string,string> = {
    glb:'model/gltf-binary', mp4:'video/mp4', webm:'video/webm', ogv:'video/ogg',
    wav:'audio/wav', mp3:'audio/mpeg', ogg:'audio/ogg', oga:'audio/ogg', opus:'audio/ogg',
    flac:'audio/flac', m4a:'audio/mp4',
};

/** Only inert, single-file previews. Never load a document or a playlist. */
export function previewMime(path: string): string | undefined {
    const ext = attachmentExtension(path);
    return Object.hasOwn(formats,ext) ? formats[ext] : explorerImageMime(path);
}

export function previewBytes(content: string, mime: string): number | undefined {
    if (mime.startsWith('image/')) return explorerImageBytes(content,mime);
    const bytes = canonicalBase64Bytes(content,MAX_PREVIEW_BYTES);
    if (!bytes || bytes < 12) return;
    const header = atob(content.slice(0,24));
    switch (mime) {
        case 'model/gltf-binary':
            if (bytes >= 32 && header.startsWith('glTF\x02\x00\x00\x00')) return bytes;
            break;
        case 'video/mp4':
        case 'audio/mp4':
            if (header.slice(4,8) === 'ftyp') return bytes;
            break;
        case 'video/webm':
            if (header.startsWith('\x1aE\xdf\xa3')) return bytes;
            break;
        case 'audio/wav':
            if (bytes >= 44 && header.startsWith('RIFF') && header.slice(8,12) === 'WAVE') return bytes;
            break;
        case 'audio/mpeg':
            if (header.startsWith('ID3') || /^\xff[\xe2-\xe7\xf2-\xf7\xfa-\xff]/u.test(header)) return bytes;
            break;
        case 'audio/flac':
            if (header.startsWith('fLaC')) return bytes;
            break;
        case 'video/ogg':
        case 'audio/ogg':
            if (header.startsWith('OggS\x00')) return bytes;
    }
}
