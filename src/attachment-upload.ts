import { extractAttachmentDocument } from './attachment-documents.ts';
import { attachmentExtension, binaryAttachmentMime, MAX_BINARY_ATTACHMENT_BYTES } from './shared/attachment-formats.ts';
import { assert, str } from './util.ts';

const maximumEncodedBytes = Math.ceil(MAX_BINARY_ATTACHMENT_BYTES / 3) * 4;

function matchesImage(bytes: Buffer, mime: string): boolean {
    switch (mime) {
        case 'image/png':
            return bytes.length >= 33 && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) && bytes.toString('ascii', 12, 16) === 'IHDR';
        case 'image/jpeg':
            return bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
        case 'image/webp':
            return bytes.length >= 16 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
        case 'image/gif':
            return bytes.length >= 13 && /^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6));
        default:
            return false;
    }
}

export async function binaryAttachment(name: string, value: unknown): Promise<{ bytes: Buffer; mime: string; text?: string }> {
    const mime = binaryAttachmentMime(name);
    assert(mime, 415, 'ATTACHMENT_FORMAT', 'Carica un PDF, un DOCX o un’immagine PNG, JPEG, WebP o GIF.');
    assert(typeof value !== 'string' || value.length <= maximumEncodedBytes, 413, 'SIZE', 'Allegato oltre 5 MiB.');
    const content = str(value, 'Contenuto', maximumEncodedBytes);
    assert(content.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(content), 400, 'ATTACHMENT_ENCODING', 'Dati dell’allegato non validi.');
    const bytes = Buffer.from(content, 'base64');
    assert(bytes.length <= MAX_BINARY_ATTACHMENT_BYTES, 413, 'SIZE', 'Allegato oltre 5 MiB.');
    assert(bytes.toString('base64') === content, 400, 'ATTACHMENT_ENCODING', 'Dati dell’allegato non validi.');
    const extension = attachmentExtension(name);
    if (extension === 'pdf' || extension === 'docx') {
        const text = await extractAttachmentDocument(bytes, extension);
        return { bytes, mime, text };
    }
    assert(matchesImage(bytes, mime), 422, 'ATTACHMENT_IMAGE', 'Il contenuto dell’immagine non corrisponde al formato del file.');
    return { bytes, mime };
}
