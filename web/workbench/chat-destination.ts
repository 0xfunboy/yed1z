import { ApiError } from '../api.ts';
import { fileReference, type FileReference } from '../chat/file-links.ts';
import type { WorkbenchScan } from '../../src/workbench-types.ts';

export const buildDirectory = /(?:^|\/)(?:build|dist)(?:\/|$)/i;

type Destination = {
  current(): boolean;
  open(path: string): Promise<void | boolean>;
  find(name: string): Promise<WorkbenchScan>;
  previous?: string;
  remember?(path: string): void;
  choose(paths: string[], partial: boolean): Promise<string | undefined>;
  t(it: string, en: string): string;
};

function missing(error: unknown): boolean {
  // A regular file in place of a directory also means the requested
  // folder does not exist. Keep permission and transport failures final.
  return error instanceof ApiError && (error.code === 'chat_file_missing' ||
    error.status === 404 && error.code === 'PATH_NOT_FOUND' ||
    error.status === 400 && error.code === 'DIRECTORY');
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
    try {
      if (await open(path) !== false) context.remember?.(path);
      return true;
    }
    catch (error) {
      if (!current()) return true;
      if (!missing(error)) throw error;
      return false;
    }
  };

  // These are path spellings, never cached bytes or authorization decisions.
  // Pinned, absolute and receipt links always keep their explicit destination.
  if (!ref.exact && context.previous && await attempt(context.previous)) return;
  if (!ref.exact && ref.suggestedPath && await attempt(ref.suggestedPath)) return;
  if (await attempt(ref.path)) return;
  if (!ref.exact && ref.fallbackPath && await attempt(ref.fallbackPath)) return;

  const name = ref.path.split('/').at(-1)!;
  const unavailable = () => new Error(t('Percorso non trovato nella cartella della chat','Path not found in the chat folder')+' · '+ref.path);
  if (ref.exact || name.length < 2 || name.length > 120 || !current()) throw unavailable();
  // A protected build directory is never a search root. Find its visible
  // parent, then authorize the original destination on the chosen host.
  const parts = ref.path.split('/');
  const blocked = parts.findIndex(part=>buildDirectory.test(part));
  const visible = blocked < 0 ? ref.path : parts.slice(0,blocked).join('/');
  if (!visible || visible.split('/').at(-1)!.length < 2) throw unavailable();
  const result = await find(visible.length <= 500 && visible.split('/').length <= 32
    ? visible : visible.split('/').at(-1)!);
  if (!current()) return;
  const windows = /^[a-z]:[\\/]/i.test(root);
  const normalize = (s:string) => windows ? s.replaceAll('\\','/').toLowerCase() : s;
  if ((windows || root.startsWith('/')) && normalize(result.rootPath) !== normalize(root))
    throw new Error(t('La cartella è cambiata. Aggiorna la vista.','The folder changed. Refresh the view.'));
  const prefix = normalize(result.rootPath).replace(/\/$/,'')+'/';
  const suffix = '/'+normalize(visible);
  const matches = new Set<string>();
  for (const entry of result.entries) {
    if (entry.restriction || entry.kind !== (blocked >= 0 || ref.directory ? 'directory' : 'file') ||
        !normalize(entry.path).startsWith(prefix) || !normalize(entry.path).endsWith(suffix)) continue;
    const relative = entry.path.slice(prefix.length).replaceAll('\\','/') + ref.path.slice(visible.length);
    if (!attempts.has(relative) && fileReference(relative,root,'record')?.path === relative) matches.add(relative);
  }
  if (!matches.size && result.truncated) throw new Error(t(
    'Ricerca incompleta. Indica il percorso relativo alla cartella della chat.',
    'Search incomplete. Use the full path relative to the chat folder.'));
  if (matches.size) {
    const paths = [...matches].sort();
    const path = paths.length === 1 ? paths[0] : await choose(paths,result.truncated);
    if (!path || !current() || await attempt(path)) return;
  }
  throw unavailable();
}
