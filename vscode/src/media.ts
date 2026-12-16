import { createHash } from 'node:crypto';
import { lstat, open, realpath, unlink, type FileHandle } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import * as vscode from 'vscode';
import type { MediaJob } from '../../src/contracts.ts';
import { directoryIdentity } from '../../src/execution/workbench-fs.ts';
import { validFolderName } from '../../src/shared/folder-name.ts';
import { downloadBytes, isMediaFile, isMediaManifest } from '../../web/download.ts';
import { boundedJson, type GatewayClient } from './client.ts';
import { currentEditorFolder } from './workbench-host.ts';

/** Only the trusted native dialog supplies a destination. For a batch, the
 * user picks one folder and the authenticated flat names stay together. */
async function chooseDestination(job: MediaJob) {
  const single = job.outputs.length === 1;
  const file = job.outputs[0];
  const extension = path.extname(file.name).slice(1);
  const base = currentEditorFolder()?.uri ?? vscode.Uri.file(homedir());
  let selected: vscode.Uri | undefined;
  if (single) {
    selected = await vscode.window.showSaveDialog({
      title:'YED1Z · Salva', saveLabel:'Salva', defaultUri:vscode.Uri.joinPath(base,file.name),
      filters:{[extension.toUpperCase()]:[extension]},
    });
  } else {
    const folders = await vscode.window.showOpenDialog({
      title:'YED1Z · Scegli la cartella di destinazione', openLabel:'Salva ' + job.outputs.length + ' file',
      defaultUri:base, canSelectFiles:false, canSelectFolders:true, canSelectMany:false,
    });
    if (folders && folders.length > 1) throw new Error('Scegli una sola cartella.');
    selected = folders?.[0];
  }
  if (!selected) return;
  if (selected.scheme !== 'file' || selected.authority || !path.isAbsolute(selected.fsPath))
    throw new Error('Seleziona una destinazione locale.');
  const folder = single ? path.dirname(selected.fsPath) : selected.fsPath;
  const name = path.basename(selected.fsPath);
  const destination = single && !path.extname(name) ? name + '.' + extension : name;
  if (single && (!validFolderName(destination) || path.extname(destination).toLowerCase() !== '.' + extension))
    throw new Error('Scegli un nome valido e mantieni l’estensione .' + extension + '.');
  const stat = await lstat(folder);
  if (!stat.isDirectory()) throw new Error('Seleziona una cartella senza collegamenti.');
  const root = await realpath(folder);
  const identity = directoryIdentity(stat);
  const unchanged = async () => await realpath(folder) === root && directoryIdentity(await lstat(root)) === identity;
  return {root, unchanged, destination, names:single ? [destination] : job.outputs.map(item=>item.name)};
}

export async function saveMedia(client: GatewayClient, manifest: string, signal: AbortSignal) {
  const check = () => {
    signal.throwIfAborted();
    if (!vscode.workspace.isTrusted || vscode.env.remoteName || vscode.env.uiKind === vscode.UIKind.Web)
      throw new Error('Apri una finestra locale e attendibile di VS Code.');
  };
  check();
  if (!isMediaManifest(manifest)) throw new Error('Manifest non disponibile.');
  const response = await client.request('GET',manifest,undefined,signal);
  const job = await boundedJson(response) as MediaJob;
  if (!response.ok || job?.job_id !== manifest.slice('/api/media/'.length) || job.status !== 'succeeded' ||
      !Array.isArray(job.outputs) || !job.outputs.length || job.outputs.length > 32)
    throw new Error('Manifest non disponibile.');
  const names = new Set<string>();
  let total = 0;
  for (const file of job.outputs) {
    if (!validFolderName(file?.name) || !isMediaFile(manifest + '/files/' + file.name) ||
        names.has(file.name.toLowerCase()) || !Number.isSafeInteger(file.bytes) || file.bytes < 1 ||
        !/^[a-f0-9]{64}$/.test(file.sha256) || (total += file.bytes) > 64 * 1024 ** 2)
      throw new Error('File del manifest non valido o esportazione troppo grande.');
    names.add(file.name.toLowerCase());
  }
  check();
  const target = await chooseDestination(job);
  check();
  if (!target) return;
  const files:Uint8Array[] = [];
  for (const file of job.outputs) {
    check();
    const output = await client.request('GET',manifest + '/files/' + file.name,undefined,signal);
    if (!output.ok) { await output.body?.cancel(); throw new Error('Download non riuscito.'); }
    const bytes = await downloadBytes(output);
    if (file.bytes !== bytes.length || file.sha256 !== createHash('sha256').update(bytes).digest('hex'))
      throw new Error('Il contenuto scaricato non corrisponde al manifest.');
    files.push(bytes);
  }
  // Reserve every name exclusively before writing the first byte. On error
  // remove only the files still belonging to this save, never a replacement.
  const created: {file:string; identity:string; handle:FileHandle}[] = [];
  const verify = async () => {
    if (!await target.unchanged()) throw new Error('La cartella di destinazione è cambiata.');
    check();
  };
  try {
    try {
      for (const name of target.names) {
        await verify();
        const file = path.join(target.root,name);
        const handle = await open(file,'wx',0o600);
        const record = {file,identity:'',handle};
        created.push(record);
        record.identity = directoryIdentity(await handle.stat());
      }
      for (const [index,{file,identity,handle}] of created.entries()) {
        await verify();
        const stat = await lstat(file);
        if (!stat.isFile() || stat.nlink !== 1 || directoryIdentity(stat) !== identity)
          throw new Error('Il file di destinazione è cambiato.');
        await handle.writeFile(files[index],{signal});
      }
      await verify();
      for (const [index,{file,identity}] of created.entries()) {
        const stat = await lstat(file);
        if (directoryIdentity(stat) !== identity || stat.nlink !== 1 || stat.size !== files[index].length)
          throw new Error('Salvataggio non verificabile. Controlla la cartella di destinazione.');
      }
    } finally {
      await Promise.all(created.map(item=>item.handle.close()));
    }
  } catch (error) {
    for (const item of created) {
      if (!await target.unchanged().catch(()=>false)) break;
      const stat = await lstat(item.file).catch(()=>undefined);
      if (stat && directoryIdentity(stat) === item.identity) await unlink(item.file).catch(()=>{});
    }
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      throw new Error('Il file esiste già. Scegli un nuovo nome o un’altra cartella.');
    throw error;
  }
  return target.destination;
}
