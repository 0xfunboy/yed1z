/** Only flat, coordinator-issued media names can cross the download bridge. */
export function isMediaManifest(path: string): boolean {
  return /^\/api\/media\/media_[a-f0-9]{32,64}$/.test(path);
}

export function isMediaFile(path: string): boolean {
  return /^\/api\/media\/media_[a-f0-9]{32,64}\/files\/[a-zA-Z0-9_-]{1,80}\.(png|glb|mp4|ogv|zip)$/.test(path);
}

export function isMediaPreview(path: string): boolean {
  return /^\/api\/media\/media_[a-f0-9]{32,64}\/preview\/[a-zA-Z0-9_-]{1,80}\.(png|glb|mp4)$/.test(path);
}

/** Routes which return opaque user downloads from the configured coordinator. */
export function isDeliveryDownload(path: string): boolean {
  return /^\/api\/artifacts\/[a-zA-Z0-9_-]+\/download$/.test(path)
    || /^\/api\/studio\/(?:godot|rpg|platformer|puzzle)\/download$/.test(path)
    || isMediaManifest(path) || isMediaFile(path)
    || /^\/api\/conversations\/[a-zA-Z0-9_-]+\/deliveries\/download\?revision=[a-f0-9]{64}$/.test(path);
}

export function downloadFilename(input: string): string {
  const basename = input.replaceAll('\\', '/').split('/').pop() ?? '';
  const name = basename.replace(/[\x00-\x1f\x7f<>:"|?*]/g, '_').trim().replace(/[. ]+$/g, '') || 'download';
  if (name.length <= 180) return name;
  const extension = name.match(/\.[a-zA-Z0-9]{1,12}$/)?.[0] ?? '';
  return name.slice(0, 180 - extension.length) + extension;
}

const maxDownload = 70 * 1024 * 1024;

/** Enforce the same limit for chunked and length-delimited responses. */
export async function downloadBytes(response: Response): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.body || Number(response.headers.get('content-length')) > maxDownload) {
    await response.body?.cancel();
    throw new Error('Download non disponibile o troppo grande.');
  }
  const chunks: Uint8Array[] = [];
  const reader = response.body.getReader();
  let length = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.byteLength;
      if (length > maxDownload) throw new Error('Download troppo grande.');
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const data = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return data;
}
