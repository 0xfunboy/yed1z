import { ApiError } from '../api.ts';
import { fileReference, type FileReference } from '../chat/file-links.ts';
import type { DirectoryListing, WorkbenchScan } from '../../src/workbench-types.ts';

export const buildDirectory = /(?:^|\/)(?:build|dist)(?:\/|$)/i;

type Destination = {
  current(): boolean;
  open(path: string): Promise<void>;
  find(name: string): Promise<WorkbenchScan>;
  list?(key: string): Promise<DirectoryListing>;
  choose(paths: string[], partial: boolean): Promise<string | undefined>;
  t(it: string, en: string): string;
};

function missing(error: unknown): boolean {
  return error instanceof ApiError && ['PATH_NOT_FOUND','chat_file_missing'].includes(error.code);
}

/** A search result is a spelling, not a grant. Every choice goes through
 * the ordinary file/folder authorization again. Never redirect a denied read. */
export async function visitChatDestination(ref: FileReference, root: string, context: Destination) {
  const {current, open, find, choose, t} = context;
  const attempts = new Set<string>();
  const attempt = async (path: string) => {
    if (!current()) return true;
    if (attempts.has(path)) return false;
    attempts.add(path);
    try { await open(path); return true; }
    catch (error) {
      if (!current()) return true;
      if (!missing(error)) throw error;
      return false;
    }
  };

  const suggested = !ref.exact && ref.suggestedPath;
  // A list introduced by a folder refers to that folder, even if a different
  // image of the same name exists at the workspace root.
  if (suggested && (!ref.path.includes('/') || ref.directory) && await attempt(suggested)) return;
  if (await attempt(ref.path)) return;
  if (suggested && await attempt(suggested)) return;

  const name = ref.path.split('/').at(-1)!;
  const unavailable = () => new Error(t('Percorso non trovato nella cartella della chat','Path not found in the chat folder')+' · '+ref.path);
  if (ref.exact || name.length < 2 || name.length > 120 || !current()) throw unavailable();
  const result = await find(name);
  if (!current()) return;
  const windows = /^[a-z]:[\\/]/i.test(root);
  const normalize = (s:string) => windows ? s.replaceAll('\\','/').toLowerCase() : s;
  if ((windows || root.startsWith('/')) && normalize(result.rootPath) !== normalize(root))
    throw new Error(t('La cartella è cambiata. Aggiorna la vista.','The folder changed. Refresh the view.'));
  const prefix = normalize(result.rootPath).replace(/\/$/,'')+'/';
  const suffix = '/'+normalize(ref.path);
  const matches = new Set<string>();
  const collect = (entries: WorkbenchScan['entries']) => {
    for (const entry of entries) {
      if (entry.restriction || entry.kind !== (ref.directory ? 'directory' : 'file') ||
          !normalize(entry.path).startsWith(prefix) || !normalize(entry.path).endsWith(suffix)) continue;
      const relative = entry.path.slice(prefix.length).replaceAll('\\','/');
      if (!attempts.has(relative) && fileReference(relative,root,'record')?.path === relative) matches.add(relative);
    }
  };
  collect(result.entries);
  // Explorer lists Artifacts but skips its descendants during a name scan.
  // Limit supplemental lookups to visible directory metadata, keep the scan
  // marked partial, and always let the user confirm any resulting path.
  if (!matches.size && result.truncated && context.list && !ref.directory && current()) {
    const folders = await find('artifacts');
    if (!current()) return;
    if (folders.rootPath !== result.rootPath) throw unavailable();
    const queue = new Set<string>();
    const enqueue = (entries: WorkbenchScan['entries'], top: boolean) => {
      for (const entry of entries) {
        if (queue.size >= 12) break;
        if (entry.kind !== 'directory' || entry.restriction || !normalize(entry.path).startsWith(prefix) ||
            top && entry.name.toLowerCase() !== 'artifacts') continue;
        const key = entry.path.slice(prefix.length).replaceAll('\\','/');
        if (fileReference(key,root,'record')?.path === key) queue.add(key);
      }
    };
    enqueue(folders.entries,true);
    const list = context.list;
    for (let offset=0; offset<queue.size && current();) {
      const keys = [...queue].slice(offset,offset+3);
      offset += keys.length;
      const pages = await Promise.all(keys.map(key=>list(key).catch(error=>{
        if (!missing(error)) throw error;
      })));
      if (!current()) return;
      for (const page of pages) {
        if (!page || page.rootPath !== result.rootPath) continue;
        collect(page.entries);
        enqueue(page.entries,false);
      }
    }
  }
  if (!matches.size && result.truncated) throw new Error(t(
    'Ricerca incompleta. Indica il percorso relativo alla cartella della chat.',
    'Search incomplete. Use the full path relative to the chat folder.'));
  if (matches.size) {
    const paths = [...matches].sort();
    const path = paths.length === 1 && !result.truncated ? paths[0] : await choose(paths,result.truncated);
    if (!path || !current() || await attempt(path)) return;
  }
  throw unavailable();
}
