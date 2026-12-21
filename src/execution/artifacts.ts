import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { chmod, lstat, mkdir, mkdtemp, open, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { protectedPath, WORKTREE_DIRECTORY } from './workspace.ts';

export interface ArtifactEntry { path: string; kind: 'file' | 'directory'; sha256?: string; bytes?: number; executable?: number; }
export interface ArtifactManifest { schema: 1; digest: string; entries: ArtifactEntry[]; bytes: number; }
export interface StagedArtifact { root: string; manifestPath: string; manifest: ArtifactManifest; dispose: () => Promise<void>; }
const SKIP = new Set(['.git', 'node_modules', '.venv', 'venv', '.ssh', '.aws', '.azure', '.gnupg', '.cloudflared', '.codex', WORKTREE_DIRECTORY]);

function excluded(relative: string): boolean {
  const parts = relative.split('/');
  // Source tools exclude build trees. Artifact identity must include them, while
  // preserving the independent credential and dependency exclusions.
  return parts.some(part => SKIP.has(part)) || protectedPath(parts.map(part => ['dist', 'build', '.next'].includes(part) ? '__build_output__' : part).join('/'));
}

async function collect(root: string, signal: AbortSignal, destination?: string): Promise<ArtifactManifest> {
  const entries: ArtifactEntry[] = []; let bytes = 0;
  async function visit(directory: string, depth: number): Promise<void> {
    signal.throwIfAborted();
    if (depth > 64) throw new Error('Artifact exceeds the maximum directory depth.');
    for (const name of (await readdir(directory)).sort()) {
      signal.throwIfAborted();
      const absolute = path.join(directory, name), relative = path.relative(root, absolute).split(path.sep).join('/');
      if (excluded(relative)) continue;
      if (entries.length >= 30_000) throw new Error('Artifact exceeds the 30,000 entry limit.');
      const before = await lstat(absolute), copied = destination ? path.join(destination, relative) : undefined;
      if (before.isSymbolicLink()) throw new Error(`Artifact contains a symbolic link (${relative}); materialize its intended content before verification.`);
      if (before.isDirectory()) {
        entries.push({ path: relative, kind: 'directory' });
        if (copied) await mkdir(copied, { mode: 0o700 });
        await visit(absolute, depth + 1);
        continue;
      }
      if (!before.isFile()) throw new Error(`Artifact contains an unsupported entry (${relative}).`);
      bytes += before.size;
      if (bytes > 512 * 1024 * 1024) throw new Error('Artifact exceeds the 512 MiB snapshot limit.');
      const source = await open(absolute, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      const output = copied ? await open(copied, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600) : undefined;
      try {
        const opened = await source.stat();
        if (!opened.isFile() || opened.ino !== before.ino || opened.dev !== before.dev) throw new Error('Artifact changed while opening a file.');
        const digest = createHash('sha256'); let readBytes = 0;
        if (before.size) {
          signal.throwIfAborted();
          for await (const raw of source.createReadStream({ autoClose: false, signal, end: before.size - 1 })) {
            const chunk = raw as Buffer; digest.update(chunk); readBytes += chunk.length;
            if (output) {
              let offset = 0;
              while (offset < chunk.length) { const part = await output.write(chunk, offset, chunk.length - offset); if (!part.bytesWritten) throw new Error('Artifact copy was incomplete.'); offset += part.bytesWritten; }
            }
          }
        }
        const after = await lstat(absolute), descriptor = await source.stat();
        if (readBytes !== before.size || after.ino !== before.ino || after.dev !== before.dev || after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs || descriptor.ctimeMs !== before.ctimeMs || after.mode !== before.mode) {
          throw new Error('Artifact changed while its immutable snapshot was being prepared. Reverify.');
        }
        entries.push({ path: relative, kind: 'file', sha256: digest.digest('hex'), bytes: readBytes, executable: before.mode & 0o111 });
        if (output) { await output.sync(); await output.chmod(0o444 | (before.mode & 0o111)); }
      } finally { await source.close(); await output?.close(); }
    }
  }
  await visit(root, 0);
  const digest = createHash('sha256').update(JSON.stringify({ schema: 1, entries })).digest('hex');
  return { schema: 1, digest, entries, bytes };
}

export async function artifactManifest(root: string, signal: AbortSignal): Promise<ArtifactManifest> { return collect(root, signal); }

/** Copy bytes first, hash those exact bytes, then deploy from this private frozen
 * tree. Editing the original checkout after approval cannot change the input.
 * Operator-owned deploy commands remain trusted code, not an OS sandbox. */
export async function stageArtifact(root: string, signal: AbortSignal): Promise<StagedArtifact> {
  const parent = await mkdtemp(path.join(os.tmpdir(), 'yed1z-artifact-'));
  await chmod(parent, 0o700);
  const stagedRoot = path.join(parent, 'content'), manifestPath = path.join(parent, 'manifest.json');
  await mkdir(stagedRoot, { mode: 0o700 });
  const dispose = async () => {
    async function thaw(directory: string): Promise<void> {
      await chmod(directory, 0o700);
      for (const entry of await readdir(directory, { withFileTypes: true })) if (entry.isDirectory()) await thaw(path.join(directory, entry.name));
    }
    await thaw(parent).catch(() => {}); await rm(parent, { recursive: true, force: true });
  };
  try {
    const manifest = await collect(root, signal, stagedRoot);
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx', mode: 0o400 });
    for (const entry of manifest.entries.filter(entry => entry.kind === 'directory').reverse()) await chmod(path.join(stagedRoot, entry.path), 0o555);
    await chmod(stagedRoot, 0o555);
    return { root: stagedRoot, manifestPath, manifest, dispose };
  } catch (error) { await dispose(); throw error; }
}
