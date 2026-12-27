// These functions also run in the native upload webview. Keep them self-contained.
export function hasDraggedFiles(data: DataTransfer | null): boolean {
  // The browser can hide the actual files until drop. Not every host advertises “Files”.
  return !!data && (!!data.files?.length || Array.from(data.types ?? []).some(type =>
    /^(?:files|application\/x-moz-file)$/i.test(type)) ||
    Array.from(data.items ?? []).some(item => item.kind === 'file'));
}

/** Snapshot all file handles synchronously, before the drag data store is closed.
 * The two collections can describe the same files. Never merge them or accept a
 * partial batch when a directory or unreadable item was also dropped. */
export function droppedFiles(data: DataTransfer): File[] | undefined {
  const items = Array.from(data.items ?? []).filter(item => item.kind === 'file');
  const files = Array.from(data.files ?? []);
  try {
    for (const item of items) {
      if (item.webkitGetAsEntry?.()?.isDirectory) return;
    }
    if (files.length < items.length) {
      files.length = 0;
      for (const item of items) {
        const file = item.getAsFile?.();
        if (!file) return;
        files.push(file);
      }
    }
  } catch {
    return;
  }
  if (!files.length || files.some(file => file.webkitRelativePath)) return;
  return files;
}
