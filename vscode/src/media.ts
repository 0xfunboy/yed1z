import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import type { MediaJob } from '../../src/contracts.ts';
import { downloadBytes, isMediaFile, isMediaManifest } from '../../web/download.ts';
import { boundedJson, type GatewayClient } from './client.ts';
import { currentEditorFolder } from './workbench-host.ts';

/** Only the local folder picker can supply the destination. Never write into a
 * remote folder, reuse an existing job directory or follow an ArtLocal link. */
export async function saveMedia(client: GatewayClient, manifest: string, signal: AbortSignal) {
  const local = () => vscode.workspace.isTrusted && !vscode.env.remoteName && vscode.env.uiKind !== vscode.UIKind.Web;
  if (!isMediaManifest(manifest) || !local()) throw new Error('Apri una finestra locale e attendibile di VS Code.');
  const id = manifest.slice('/api/media/'.length);
  const selected = await vscode.window.showOpenDialog({
    title: 'YED1Z · Scegli la cartella di destinazione',
    canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
    openLabel: 'Salva file e manifest in ArtLocal/', defaultUri: currentEditorFolder()?.uri,
  });
  signal.throwIfAborted();
  if (!selected?.length) return;
  if (selected.length !== 1 || selected[0].scheme !== 'file' || !path.isAbsolute(selected[0].fsPath))
    throw new Error('Seleziona una cartella locale.');
  const root = path.join(await realpath(selected[0].fsPath),'ArtLocal');
  const response = await client.request('GET',manifest,undefined,signal);
  const job = await boundedJson(response) as MediaJob;
  if (!response.ok || job?.job_id !== id || job.status !== 'succeeded' || !Array.isArray(job.outputs) ||
      !job.outputs.length || job.outputs.length > 32) throw new Error('Manifest non disponibile.');
  const files = new Map<string,Uint8Array>();
  let total = 0;
  for (const file of job.outputs) {
    const endpoint = manifest + '/files/' + file.name;
    total += file.bytes;
    if (typeof file.name !== 'string' || !isMediaFile(endpoint) || /^(con|prn|aux|nul|com\d|lpt\d)\./i.test(file.name)
      || files.has(file.name) || !Number.isSafeInteger(file.bytes) || file.bytes < 1 || total > 64 * 1024 ** 2)
      throw new Error('File del manifest non valido o esportazione troppo grande.');
    const output = await client.request('GET',endpoint,undefined,signal);
    if (!output.ok) { await output.body?.cancel(); throw new Error('Download non riuscito.'); }
    const bytes = await downloadBytes(output);
    if (file.bytes !== bytes.length || file.sha256 !== createHash('sha256').update(bytes).digest('hex'))
      throw new Error('Il contenuto scaricato non corrisponde al manifest.');
    files.set(file.name,bytes);
  }
  files.set('manifest.json',Buffer.from(JSON.stringify(job,null,2) + '\n'));
  const check = () => {
    signal.throwIfAborted();
    if (!local()) throw new Error('La cartella non è più attendibile.');
  };
  check();
  await mkdir(root,{mode:0o700}).catch(error => { if (error.code !== 'EEXIST') throw error; });
  if (!(await lstat(root)).isDirectory() || await realpath(root) !== root) throw new Error('ArtLocal deve essere una cartella locale senza collegamenti.');
  const folder = await mkdtemp(path.join(root,id + '-'));
  for (const [name,bytes] of files) {
    check();
    if (await realpath(folder) !== folder) throw new Error('La cartella di destinazione è cambiata.');
    await writeFile(path.join(folder,name),bytes,{flag:'wx',mode:0o600,signal});
  }
  return 'ArtLocal/' + path.basename(folder);
}
