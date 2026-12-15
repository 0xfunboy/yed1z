import type { WorkspaceFile } from './workbench-types.ts';
import { explorerImageBytes, explorerImageMime } from './shared/explorer-image.ts';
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
