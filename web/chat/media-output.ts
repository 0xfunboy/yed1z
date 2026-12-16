import type { MediaFile } from '../../src/contracts.ts';
import { previewBytes } from '../../src/shared/preview-media.ts';
import { MAX_PREVIEW_BYTES } from '../../src/shared/explorer-image.ts';
import type { ClientApi } from '../api.ts';
import { isMediaPreview } from '../download.ts';
import type { ViewControls } from '../ui/controls.ts';
import { onPreviewVisible } from './image-preview.ts';

/** Use only the output in the owner's manifest, never the workspace filename. */
export async function readMediaPreview(api: ClientApi, path: string, file: MediaFile) {
  const preview = path + '/preview/' + file.name;
  if (!isMediaPreview(preview) || file.bytes > MAX_PREVIEW_BYTES) throw new Error('Invalid preview');
  const result = await api.request<MediaFile & {base64:string}>('GET',preview);
  if (result.name !== file.name || result.sha256 !== file.sha256 || result.bytes !== file.bytes || result.mime !== file.mime)
    throw new Error('Preview mismatch');
  return result.base64;
}

export function mediaPlayer(ui: ViewControls, file: MediaFile, read: () => Promise<string>, unavailable: string) {
  const player = file.mime.startsWith('audio/') ? ui.el('audio') : ui.el('video');
  player.controls = true;
  if ('playsInline' in player) player.playsInline = true;
  player.setAttribute('aria-label',file.name);
  const failed = () => { if (player.isConnected) player.replaceWith(ui.el('div','media-error',unavailable)); };
  player.addEventListener('error',failed,{once:true});
  onPreviewVisible(player, async () => {
    try {
      const content = await read();
      if (!player.isConnected) return;
      if (!file.bytes || previewBytes(content,file.mime) !== file.bytes) return failed();
      player.src = 'data:' + file.mime + ';base64,' + content;
    } catch { failed(); }
  });
  return player;
}
