import { ATTACHMENT_BINARY_MIME, binaryAttachmentMime } from '../../src/shared/attachment-formats.ts';

/** Snapshot files during the paste event. A browser can expose the same files
 * through both lists, alongside alternate text and HTML representations. */
export function clipboardImages(data: DataTransfer | null): File[] {
  if (!data) return [];
  const image = (file: File) => /^image\//i.test(file.type) ||
    (!file.type || file.type === 'application/octet-stream') && !!binaryAttachmentMime(file.name)?.startsWith('image/');
  const files = Array.from(data.files ?? []).filter(image);
  if (files.length) return files;
  for (const item of Array.from(data.items ?? [])) {
    const file = item.kind === 'file' && item.getAsFile();
    if (file && image(file)) files.push(file);
  }
  return files;
}

/** A screenshot can arrive as an unnamed blob. Keep image uploads on the
 * binary path and use only formats supported by the attachment service. */
export function clipboardImageName(file: File): string | undefined {
  const declared = file.type.toLowerCase();
  const inferred = binaryAttachmentMime(file.name);
  const mime = !declared || declared === 'application/octet-stream' ? inferred : declared === 'image/jpg' ? 'image/jpeg' : declared;
  if (!mime?.startsWith('image/')) return;
  if (inferred === mime) return file.name;
  const extension = Object.entries(ATTACHMENT_BINARY_MIME).find(([, type]) => type === mime)?.[0];
  if (extension) return `${file.name.replace(/\.[^.]*$/, '') || 'image'}.${extension}`;
}
