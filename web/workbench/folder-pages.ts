import type { DirectoryListing } from '../../src/workbench-types.ts';

type FolderReader = (key: string, cursor?: string) => Promise<DirectoryListing>;

type Folder = {
  page?: DirectoryListing;
  pending?: Promise<DirectoryListing>;
  cursors: Set<string>;
};

/** One directory stream per authorized root and path. Tree, grid and startup
 * can join at different times without repeating a request. Only names and
 * entry metadata are cached. Never follow entries to prefetch file contents. */
export class FolderPages {
  private folders = new Map<string, Folder>();
  private readonly invalidPage: () => string;
  constructor(invalidPage: () => string) { this.invalidPage = invalidPage; }
  clear() { this.folders.clear(); }
  invalidate(key: string) { this.folders.delete(key); }
  /** A listing started before a file was created can still be in flight.
   * Keep warm branches where the child is known, but never let an older
   * page or cursor hide a verified destination. load() ignores stale readers. */
  invalidateMissingChild(key: string, name: string, directory = false) {
    const folder = this.folders.get(key);
    if (folder && !folder.page?.entries.some(entry => entry.name === name &&
        (!directory || entry.kind === 'directory' && !entry.restriction)))
      this.invalidate(key);
  }

  async load(key: string, read: FolderReader, current: () => boolean,
    render?: (snapshot: DirectoryListing, append: boolean, more: boolean) => void, ready?: () => void) {
    let folder = this.folders.get(key);
    if (!folder) {
      folder = { cursors: new Set<string>() };
      this.folders.set(key, folder);
    }
    const active = folder;
    let last: DirectoryListing | undefined, shown = 0;
    const valid = () => current() && this.folders.get(key) === active;
    const yieldToInput = () => new Promise(resolve => setTimeout(resolve, 0));
    while (valid()) {
      if (!active.page || active.page === last) {
        const previous = active.page, cursor = previous?.nextCursor;
        active.pending ??= read(key, cursor).then(page => {
          if (previous && (page.rootPath !== previous.rootPath || page.path !== previous.path || page.serverId !== previous.serverId) ||
              page.nextCursor && active.cursors.has(page.nextCursor)) {
            throw new Error(this.invalidPage());
          }
          if (page.nextCursor) active.cursors.add(page.nextCursor);
          active.page = previous ? { ...page, entries: previous.entries.concat(page.entries) } : page;
          return active.page;
        }).finally(() => { active.pending = undefined; });
        await active.pending;
      }
      if (!valid()) return;
      last = active.page!;
      // A warm directory can already contain thousands of entries. Paint
      // small batches so that switching server can stop even a cached render.
      if (render) {
        do {
          const end = Math.min(shown + 96, last.entries.length);
          render({ ...last, entries: last.entries.slice(shown, end) }, shown > 0, end < last.entries.length || !!last.nextCursor);
          shown = end;
          if (end < last.entries.length) {
            await yieldToInput();
            if (!valid()) return;
          }
        } while (shown < last.entries.length);
      }
      ready?.();
      if (!last.nextCursor) return;
      // Let typing and navigation run between pages even with an in-process reader.
      await yieldToInput();
    }
  }
}
