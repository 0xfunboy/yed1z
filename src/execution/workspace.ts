import path from 'node:path';
import { MAX_OUTPUT_BYTES } from '../output-file.ts';
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { lstat, mkdir, open, readdir, readlink, realpath } from 'node:fs/promises';

export const MAX_FILE_BYTES = 500_000;
export const WORKTREE_DIRECTORY = 'yed1z-worktrees';
export const WORKBENCH_TRASH = '.yed1z-trash';
const EXCLUDED = new Set(['.git', 'node_modules', '.venv', 'venv', '.next', 'dist', 'build', '.ssh', '.aws', '.azure', '.gnupg', '.cloudflared', '.codex', WORKBENCH_TRASH, WORKTREE_DIRECTORY]);
export const sha256 = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex');
export function protectedPath(relative: string): boolean {
  return relative.split(/[\\/]/).some(part => EXCLUDED.has(part) ||
    (/^\.env(?:\.|$)/i.test(part) && !/^\.env\.(?:example|sample|template)$/i.test(part)) ||
    (/^api_keys\.json(?:\.|$)/i.test(part) && !/^api_keys\.json\.(?:example|sample|template)$/i.test(part)) ||
    /^(?:id_rsa|id_ed25519|credentials|auth\.json|secrets?\.(?:json|ya?ml|toml))$/i.test(part) || /\.(?:pem|p12|pfx|key)$/i.test(part));
}
export function relativePath(value: string, label = 'path'): string {
  return checkedPath(value,label,true);
}
function checkedPath(value:string,label:string,excludeProtected:boolean):string {
  if (typeof value !== 'string' || !value || value.length > 4096 || value.includes('\0') || path.isAbsolute(value) || value.includes('\\') || value.split('/').includes('..') || (excludeProtected && protectedPath(value))) {
    throw new Error(`Invalid ${label}: it must stay inside the configured workspace and cannot include protected credentials.`);
  }
  return value;
}
export async function workspaceRoot(configuredRoot: string, workspace = '.'): Promise<string> {
  if (!path.isAbsolute(configuredRoot)) throw new Error('The operator must configure an absolute workspace root.');
  const root = await realpath(configuredRoot), target = path.resolve(root, workspace);
  if (/(?:^|\/)\.git\/yed1z-worktrees\/run_[a-f0-9]{32}$/u.test(workspace)) {
    if (path.isAbsolute(workspace) || workspace.includes('\\') || workspace.split('/').includes('..') || !target.startsWith(root.endsWith(path.sep) ? root : root + path.sep)) throw new Error('Managed worktree is outside the configured root.');
    if ((await realpath(target)) !== target) throw new Error('Managed worktree must not use a symlink.');
  } else {
    relativePath(workspace, 'workspace');
    const check = new Workspace(root, new AbortController().signal);
    await check.resolve(workspace);
  }
  if (!(await lstat(target)).isDirectory()) throw new Error('Configured workspace is not a directory.');
  return target;
}
/** Read-only access with the same containment, identity and size checks for
 * Explorer and workspace tools. Only the former has a separate preview policy. */
export class WorkspaceReader {
  readonly root: string;
  readonly signal: AbortSignal;
  private readonly previewAllowed?: (path:string)=>boolean;
  constructor(root: string, signal: AbortSignal, previewAllowed?: (path:string)=>boolean) {
    this.root=root; this.signal=signal; this.previewAllowed=previewAllowed;
  }
  async resolve(relative: string, missing = false): Promise<string> {
    this.signal.throwIfAborted();
    checkedPath(relative,'path',!this.previewAllowed);
    const root = await realpath(this.root), target = path.resolve(root, relative);
    if (target !== root && !target.startsWith(root.endsWith(path.sep) ? root : root + path.sep)) throw new Error('Path escapes the workspace.');
    let cursor = root;
    for (const part of path.relative(root, target).split(path.sep).filter(Boolean)) {
      cursor = path.join(cursor, part);
      try { if ((await lstat(cursor)).isSymbolicLink()) throw new Error('Symlinks are not allowed in workspace tools.'); }
      catch (error) { if (missing && (error as NodeJS.ErrnoException).code === 'ENOENT') break; throw error; }
    }
    return target;
  }
  async readOutput(relative: string): Promise<Buffer> {
    return this.readBytes(relative, MAX_OUTPUT_BYTES, '8 MiB');
  }
  // Every read pins the file and verifies identity again before publishing
  // any bytes. Consumers of the scratch buffer must copy what they retain.
  private async scan(relative:string, maximum:number, limit:string, accept:(part:Buffer,offset:number,size:number)=>void) {
    if (this.previewAllowed && !this.previewAllowed(relative)) throw new Error('Invalid preview path.');
    const target = await this.resolve(relative);
    const handle = await open(target, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0));
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.nlink !== 1) throw new Error('Expected a regular file. External or hard-linked files (hard links) are not allowed.');
      if (stat.size > maximum) throw new Error(`Expected a regular file up to ${limit}.`+(maximum===MAX_FILE_BYTES?' Use startLine and endLine for large text logs up to 32 MiB.':''));
      const bytes=Buffer.allocUnsafe(Math.min(64*1024,stat.size));
      let offset=0;
      while (offset<stat.size) {
        this.signal.throwIfAborted();
        const {bytesRead}=await handle.read(bytes,0,Math.min(stat.size-offset,bytes.length),offset);
        if (!bytesRead) throw new Error('File changed during delivery.');
        accept(bytes.subarray(0,bytesRead),offset,stat.size);
        offset+=bytesRead;
      }
      this.signal.throwIfAborted();
      const after = await lstat(await this.resolve(relative));
      if (after.dev !== stat.dev || after.ino !== stat.ino || after.size !== stat.size || after.ctimeMs !== stat.ctimeMs || after.nlink !== 1) throw new Error('File changed during delivery.');
    } finally { await handle.close(); }
  }
  private async readBytes(relative:string,maximum:number,limit:string):Promise<Buffer> {
    let output:Buffer|undefined;
    await this.scan(relative,maximum,limit,(part,offset,size)=>{
      output??=Buffer.alloc(size);
      part.copy(output,offset);
    });
    return output??Buffer.alloc(0);
  }
  /** Streaming text consumers must keep data local until validation finishes. */
  async scanText(relative:string,explicit:boolean,append:(chunk:string)=>void) {
    const digest=createHash('sha256');
    const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
    const decode=(part?:Buffer)=>{
      try { return decoder.decode(part,{stream:!!part}); }
      catch { throw new Error('Workspace text must be valid UTF-8.'); }
    };
    await this.scan(relative,explicit?32*1024*1024:MAX_FILE_BYTES,explicit?'32 MiB':'500 KB',part=>{
      if (part.includes(0)) throw new Error('Binary files are not text context.');
      digest.update(part);
      append(decode(part));
    });
    append(decode());
    return digest.digest('hex');
  }
  /** An explicit line window may address large logs. The hash and total
   * refer to the complete file, but only the bounded selection is retained. */
  async readLines(relative:string,start:number,end:number,explicit:boolean) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start<1 || end<start || end-start>2000)
      throw new Error('Invalid bounded line range.');
    const limit=96_000;
    let line=1,selected=start===1?'1: ':'';
    const append=(text:string)=>{
      let cursor=0;
      while (cursor<text.length) {
        const next=text.indexOf('\n',cursor);
        if (line>=start && line<=end && selected.length<=limit)
          selected+=text.slice(cursor,Math.min(next<0?text.length:next,cursor+limit+1-selected.length));
        if (next<0) break;
        cursor=next+1;
        line++;
        if (line>=start && line<=end && selected.length<=limit) selected+=(line===start?'':'\n')+line+': ';
      }
    };
    const hash=await this.scanText(relative,explicit,append);
    const data={sha256:hash,totalLines:line,firstLine:start,lastLine:Math.min(line,end),completeLines:start<=line && selected.length<=limit};
    const cut=/[\uD800-\uDBFF]/u.test(selected[limit-1]??'')?limit-1:limit;
    return {data,text:selected.slice(0,cut)};
  }
  async read(relative: string): Promise<string> {
    const bytes = await this.readBytes(relative, MAX_FILE_BYTES, '500 KB');
    if (bytes.includes(0)) throw new Error('Binary files are not text context.');
    try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
    catch { throw new Error('Workspace text must be valid UTF-8.'); }
  }
}

export class Workspace extends WorkspaceReader {
  constructor(root: string, signal: AbortSignal) { super(root,signal); }
  async list(directory = '.', exclude = protectedPath): Promise<{ files: string[]; truncated: boolean }> {
    const start = await this.resolve(directory), files: string[] = []; let directories = 0, truncated = false;
    const visit = async (folder: string, depth: number): Promise<void> => {
      this.signal.throwIfAborted();
      if (depth > 12 || directories++ >= 2000 || files.length >= 500) { truncated = true; return; }
      for (const entry of (await readdir(folder, { withFileTypes: true })).sort((a,b) => a.name.localeCompare(b.name))) {
        if (files.length >= 500) { truncated = true; break; }
        const absolute = path.join(folder, entry.name), relative = path.relative(this.root, absolute).split(path.sep).join('/');
        if (entry.isSymbolicLink() || exclude(relative)) continue;
        if (entry.isDirectory() && !entry.name.startsWith('.')) await visit(absolute, depth + 1);
        else if (entry.isFile()) files.push(relative);
      }
    };
    await visit(start, 0); return { files, truncated };
  }
  async write(relative: string, after: string, expectedBefore: string | undefined): Promise<void> {
    if (typeof after !== 'string' || after.includes('\0') || Buffer.byteLength(after) > MAX_FILE_BYTES) throw new Error('Invalid text content or file too large.');
    const target = await this.resolve(relative, true);
    let before: string | undefined;
    try { before = await this.read(relative); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    if (before !== expectedBefore) throw new Error('File changed during approval. Read it again before writing.');
    await mkdir(path.dirname(target), { recursive: true }); await this.resolve(relative, true);
    const flags = constants.O_RDWR | (constants.O_NOFOLLOW ?? 0) | (before === undefined ? constants.O_CREAT | constants.O_EXCL : 0);
    const handle = await open(target, flags, 0o600);
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.nlink > 1) throw new Error('Writing non-regular or hard-linked files is not allowed.');
      if (before !== undefined && (stat.size > MAX_FILE_BYTES || await handle.readFile('utf8') !== before)) throw new Error('File changed before the write.');
      const bytes = Buffer.from(after); let offset = 0;
      while (offset < bytes.length) { this.signal.throwIfAborted(); const written = await handle.write(bytes, offset, bytes.length - offset, offset); if (!written.bytesWritten) throw new Error('Incomplete write.'); offset += written.bytesWritten; }
      await handle.truncate(bytes.length); await handle.sync();
    } finally { await handle.close(); }
  }
}

/** Digest source and project files without enumerating credentials, dependencies and build caches. */
export async function workspaceDigest(workspace: Workspace, files?: Map<string, string>, options: {
  exclude?: (relative: string) => boolean;
  rememberText?: (relative: string, content: Buffer) => void;
  canRememberText?: (relative: string, size: number) => boolean;
} = {}): Promise<string> {
  const exclude = options.exclude ?? protectedPath;
  const manifest = createHash('sha256');
  let entries = 0;
  let bytes = 0;
  // The optional snapshot deadline may expire during open/stat. In Node 24 a
  // ReadStream created with an already aborted signal can emit an unhandled
  // error even when its async iterator rejects. Read from the pinned handle
  // instead, with a single bounded scratch buffer across the traversal.
  const scratch = Buffer.allocUnsafe(128 * 1024);
  async function visit(directory: string, depth: number): Promise<void> {
    workspace.signal.throwIfAborted();
    if (depth > 64) throw new Error('Workspace exceeds the verification snapshot depth limit.');
    await workspace.resolve(path.relative(workspace.root, directory).split(path.sep).join('/') || '.');
    const children = (await readdir(directory)).sort();
    for (const name of children) {
      const absolute = path.join(directory, name);
      const relative = path.relative(workspace.root, absolute).split(path.sep).join('/');
      if (exclude(relative)) continue;
      workspace.signal.throwIfAborted();
      if (++entries > 30_000) throw new Error('Workspace exceeds the verification snapshot entry limit.');
      const info = await lstat(absolute);
      if (info.isDirectory()) {
        manifest.update(JSON.stringify(['directory', relative, info.mode & 0o777]));
        await visit(absolute, depth + 1);
        continue;
      }
      if (info.isSymbolicLink()) {
        manifest.update(JSON.stringify(['symlink', relative, await readlink(absolute)]));
        continue;
      }
      if (!info.isFile()) throw new Error('Workspace contains an unsupported entry for a verification snapshot.');
      bytes += info.size;
      if (bytes > 512 * 1024 * 1024) throw new Error('Workspace exceeds the verification snapshot byte limit.');
      const file = await open(absolute, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      try {
        const opened = await file.stat();
        if (!opened.isFile() || opened.ino !== info.ino || opened.dev !== info.dev) throw new Error('Workspace entry changed during verification.');
        const content = createHash('sha256');
        const preview = opened.nlink === 1 && options.canRememberText?.(relative, info.size) ? Buffer.alloc(info.size) : undefined;
        const buffer = preview ?? scratch;
        let offset = 0;
        while (offset < info.size) {
          workspace.signal.throwIfAborted();
          const start = preview ? offset : 0;
          const { bytesRead } = await file.read(buffer, start, Math.min(scratch.length, info.size - offset), offset);
          if (!bytesRead) throw new Error('Workspace file changed while reading the verification snapshot.');
          content.update(buffer.subarray(start, start + bytesRead));
          offset += bytesRead;
        }
        const after = await lstat(absolute);
        workspace.signal.throwIfAborted();
        if (after.dev !== info.dev || after.ino !== info.ino || after.size !== info.size || after.mtimeMs !== info.mtimeMs || after.ctimeMs !== info.ctimeMs || after.mode !== info.mode) {
          throw new Error('Workspace changed while creating the verification snapshot. Retry the check.');
        }
        const digest = content.digest('hex');
        files?.set(relative, digest);
        if (preview) options.rememberText?.(relative, preview);
        manifest.update(JSON.stringify(['file', relative, info.mode & 0o777, digest]));
      } finally {
        await file.close();
      }
    }
  }
  await visit(workspace.root, 0);
  workspace.signal.throwIfAborted();
  return manifest.digest('hex');
}
