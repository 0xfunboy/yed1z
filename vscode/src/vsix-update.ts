import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { isDeepStrictEqual } from 'node:util';
import { fromBufferPromise } from 'yauzl';

// Neither the chat gateway, a workspace nor a webview can select an update origin.
const source = 'https://raw.githubusercontent.com/0xfunboy/yed1z/';
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const digest = /^[a-f0-9]{64}$/u;
const revision = /^[a-f0-9]{40}$/u;
const maxArchive = 32 << 20;
const hour = 3600_000;

export interface UpdateHost {
  folder: string;
  storage: string;
  version: string;
  signal: AbortSignal;
  permitted(): boolean;
  install(vsix: string): PromiseLike<unknown>;
}

function verify(condition: unknown): asserts condition {
  if (!condition) throw new Error('Verifica del pacchetto YED1Z non riuscita.');
}

async function download(url: string, limit: number, signal: AbortSignal) {
  const response = await fetch(url, { credentials: 'omit', redirect: 'error', cache: 'no-store', signal,
    referrerPolicy: 'no-referrer' });
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Risposta senza contenuto.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    verify(response.status === 200 && !response.redirected && Number(response.headers.get('content-length')) <= limit);
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      verify(size <= limit);
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => undefined); }
}

// Release candidates can be repackaged under the same RC. Refuse numeric
// downgrades even after a manual install with no prior update history.
function versionParts(version: string) {
  verify(typeof version === 'string');
  const match = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:-rc\.(\d{1,6}))?$/u.exec(version);
  verify(match);
  return [+match[1], +match[2], +match[3], match[4] ? +match[4] : Infinity];
}

async function release(host: UpdateHost, signal: AbortSignal) {
  const data = JSON.parse((await download(source + 'main/release/manifest.json', 256 << 10, signal)).toString('utf8'));
  const published = data.artifactPublication;
  verify(data.schema === 3 && data.repository === 'https://github.com/0xfunboy/yed1z' &&
    data.branch === 'main' && data.editorProduct === 'YED1Z');
  if (data.deployment?.status !== 'qualified-live' || data.ci?.status !== 'success') return;
  const { version, vsix, vsixBytes: bytes, vsixSha256: hash, runtimeArtifactDigest: runtime } = data;
  const time = Date.parse(data.generatedAt);
  verify(data.deployment.verificationRecordedAfterPublication === true && published?.status === 'qualified' &&
    typeof published.commit === 'string' && revision.test(published.commit) && data.ci.commit === published.commit &&
    typeof data.sourceRevision === 'string' && revision.test(data.sourceRevision) && published.sourceCommit === data.sourceRevision &&
    typeof runtime === 'string' && digest.test(runtime) && published.runtimeArtifactDigest === runtime &&
    Number.isFinite(time) && time <= Date.now() + 5 * 60_000 &&
    typeof hash === 'string' && digest.test(hash) && Number.isSafeInteger(bytes) && bytes > 0 && bytes <= maxArchive);
  const old = versionParts(host.version), next = versionParts(version);
  const change = next.findIndex((value, i) => value !== old[i]);
  if (change >= 0 && next[change] < old[change]) return;
  verify(vsix === 'artifacts/yed1z-' + version + '.vsix');
  return { version, bytes, hash, runtime, time, url: source + published.commit + '/' + vsix };
}

function packageIdentity(bytes: Buffer, version: string) {
  const pkg = JSON.parse(bytes.toString('utf8'));
  verify(pkg.name === 'haloforge' && pkg.publisher === 'funboy' && pkg.version === version &&
    pkg.main === './dist/extension.cjs' && pkg.extensionKind?.length === 1 && pkg.extensionKind[0] === 'workspace');
  delete pkg.__metadata; // VS Code may add host-local installation metadata.
  return pkg;
}

// Inspect bytes before giving them to VS Code. No archive entry is extracted.
async function matchesInstalled(host: UpdateHost, bytes: Buffer, version: string) {
  const archive = await fromBufferPromise(bytes, { strictFileNames: true });
  const names = new Set<string>();
  let total = 0, same = host.version === version, verifiedPackage = false;
  try {
    for await (const entry of archive.eachEntry()) {
      const key = entry.fileName.toLowerCase();
      total += entry.uncompressedSize;
      verify(!names.has(key) && names.size < 256 && total <= (128 << 20) &&
        entry.uncompressedSize <= maxArchive && ((entry.externalFileAttributes >>> 16) & 0xf000) !== 0xa000);
      names.add(key);
      if (entry.fileName === 'extension.vsixmanifest' || entry.fileName === '[Content_Types].xml') continue;
      verify(/^extension\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/u.test(entry.fileName));
      const name = entry.fileName.slice('extension/'.length);
      if (!same && name !== 'package.json') continue;
      const content = await buffer(await archive.openReadStreamPromise(entry));
      const installed = same ? await readFile(join(host.folder, name)).catch(() => undefined) : undefined;
      if (name === 'package.json') {
        const identity = packageIdentity(content, version);
        verifiedPackage = true;
        same = !!installed && isDeepStrictEqual(packageIdentity(installed, host.version), identity);
      } else if (!installed?.equals(content)) same = false;
    }
    verify(verifiedPackage && names.has('extension/dist/extension.cjs') &&
      names.has('extension/web/app.js') && names.has('extension.vsixmanifest'));
    return same;
  } finally { archive.close(); }
}

type Receipt = { time: number; hash: string; attempted: boolean };
async function receipt(file: string): Promise<Receipt | undefined> {
  const bytes = await readFile(file, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (bytes === undefined) return;
  const result = JSON.parse(bytes);
  verify(Number.isFinite(result.time) && digest.test(result.hash) && typeof result.attempted === 'boolean');
  return result;
}

async function record(file: string, value: Receipt) {
  const temp = file + '.' + randomUUID();
  await writeFile(temp, JSON.stringify(value), { flag: 'wx', mode: 0o600 });
  await rename(temp, file);
}

async function check(host: UpdateHost, manual: boolean) {
  const signal = AbortSignal.any([host.signal, AbortSignal.timeout(90_000)]);
  const file = join(host.storage, 'release.json');
  const previous = await receipt(file);
  const next = await release(host, signal);
  if (!next || previous && (previous.time > next.time || previous.time === next.time && previous.hash !== next.hash))
    return 'unavailable';
  if (!manual && previous?.hash === next.hash) return previous.attempted ? 'pending' : 'current';
  const bytes = await download(next.url, next.bytes, signal);
  verify(bytes.length === next.bytes && sha(bytes) === next.hash);
  const entry = { time: next.time, hash: next.hash, attempted: false };
  if (await matchesInstalled(host, bytes, next.version)) {
    await record(file, entry);
    return 'current';
  }
  // The host can receive a new VSIX before its live receipt reaches the CDN.
  // An explicit check can also bring a manually installed old archive up to date.
  if (!manual && host.version === next.version) {
    const installed = JSON.parse(await readFile(join(host.folder, 'package.json'), 'utf8'));
    if (installed.__metadata?.installedTimestamp > next.time) return 'unavailable';
  }
  // An old CDN manifest must not replace a freshly deployed package.
  const health = JSON.parse((await download('https://portal.example.invalid/health', 64 << 10, signal)).toString('utf8'));
  if (health.ok !== true || health.version !== next.version || health.artifactDigest !== next.runtime) return 'unavailable';
  const directory = await mkdtemp(join(host.storage, 'vsix-'));
  try {
    const vsix = join(directory, 'yed1z.vsix');
    await writeFile(vsix, bytes, { flag: 'wx', mode: 0o600 });
    // Persist before handing off: the editor may restart this host immediately.
    // After an ambiguous install only an explicit user request may retry it.
    if (!host.permitted() || signal.aborted) return 'disabled';
    await record(file, { ...entry, attempted: true });
    if (!host.permitted() || signal.aborted) {
      // We still hold the host lock and have not invoked VS Code yet. Restore
      // the last receipt so re-enabling updates is enough to resume this build.
      if (previous) await record(file, previous);
      else await rm(file);
      return 'disabled';
    }
    try { if (await host.install(vsix) === false) return 'failed'; }
    catch { return 'failed'; }
    return 'installed';
  } finally { await rm(directory, { recursive: true, force: true }); }
}

// VS Code can start one extension host per window. Use the private storage of
// the active host/profile, not the workspace or a shared local/remote Memento.
export async function checkForUpdate(host: UpdateHost, manual: boolean) {
  if (!host.permitted() || host.signal.aborted) return 'disabled';
  await mkdir(host.storage, { recursive: true, mode: 0o700 });
  const lock = join(host.storage, 'update.lock');
  try { await mkdir(lock); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    if (Date.now() - (await stat(lock)).mtimeMs < hour) return 'busy';
    await rmdir(lock);
    await mkdir(lock);
  }
  try { return await check(host, manual); }
  finally { await rmdir(lock); }
}
