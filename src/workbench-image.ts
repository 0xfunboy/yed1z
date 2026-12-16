import type { WorkspaceFile } from './workbench-types.ts';
import { explorerImageBytes, explorerImageMime } from './shared/explorer-image.ts';
import { previewBytes, previewMime } from './shared/preview-media.ts';
import { assert, hash } from './util.ts';

export function workspaceImage(path: string, bytes: Buffer): WorkspaceFile {
    const imageMime = explorerImageMime(path);
    // Creating an empty file in Explorer also reads it back before confirming.
    if (!bytes.length) return {path, content:'', bytes:0, sha256:hash(bytes)};
    const content = bytes.toString('base64');
    assert(imageMime && explorerImageBytes(content, imageMime) === bytes.length,
        415, 'IMAGE_FORMAT', 'Il contenuto non corrisponde al formato dell’immagine.');
    return {path, imageMime, content, bytes:bytes.length, sha256:hash(bytes)};
}

/** A changed-file preview belongs to the recorded revision, even if a newer
 * file with the same name is present in the workspace. */
export function workspacePreview(path: string, bytes: Buffer, expected: string): WorkspaceFile {
    const sha256 = hash(bytes);
    assert(sha256 === expected,409,'FILE_CHANGED','Il file è cambiato dopo questa operazione.');
    const mediaMime = previewMime(path);
    const content = bytes.toString('base64');
    assert(mediaMime && previewBytes(content,mediaMime) === bytes.length,
        415,'PREVIEW_FORMAT','Il formato del file non consente l’anteprima.');
    return {path,content,sha256,bytes:bytes.length,mediaMime};
}
