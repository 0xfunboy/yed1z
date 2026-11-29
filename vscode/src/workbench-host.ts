import * as vscode from 'vscode';
import { readFile, realpath, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import type { WorkspaceEditorProposal } from '../../src/workbench-types.ts';

/** Observes the extension host, never a path or identity supplied by the webview. */
export async function editorFolder(): Promise<WorkspaceEditorProposal | undefined> {
  if (!vscode.workspace.isTrusted) throw new Error('Rendi attendibile il workspace prima di associarlo al progetto.');
  const folders = (vscode.workspace.workspaceFolders ?? []).filter(folder => ['file', 'vscode-remote'].includes(folder.uri.scheme));
  if (!folders.length) throw new Error('Apri una cartella sul server in VS Code prima di associarla al progetto.');
  const chosen = folders.length === 1 ? folders[0] : (await vscode.window.showQuickPick(folders.map(folder => ({
    label: folder.name, description: folder.uri.fsPath, folder,
  })), { title: 'yed1z · Cartella dell’editor da verificare sul server' }))?.folder;
  if (!chosen) return;
  const canonical = await realpath(chosen.uri.fsPath);
  if (!(await stat(canonical)).isDirectory()) throw new Error('La cartella dell’editor non è disponibile.');
  let identity: string;
  try { identity = (await readFile('/etc/machine-id', 'utf8')).trim(); }
  catch { throw new Error('Questo host non espone un’identità macchina verificabile. Usa Remote SSH sul server del progetto oppure il selettore cartelle del gateway.'); }
  if (!/^[a-f0-9]{32}$/i.test(identity)) throw new Error('Identità macchina non valida: associazione automatica non disponibile.');
  return { path: canonical, machineIdentity: 'machine-sha256:' + createHash('sha256').update('yed1z-machine-v1\0' + identity.toLowerCase()).digest('hex') };
}

/** Explicit file chooser; never scans keys, follows Include, or runs ProxyCommand. */
export async function importSshConfig(): Promise<string | undefined> {
  if (!vscode.workspace.isTrusted) throw new Error('Rendi attendibile il workspace prima di importare una configurazione SSH.');
  const files = await vscode.window.showOpenDialog({ title: 'yed1z · Importa alias SSH (solo config, nessuna chiave)', canSelectMany: false, canSelectFiles: true, canSelectFolders: false });
  if (!files?.length) return;
  const bytes = await vscode.workspace.fs.readFile(files[0]!);
  if (bytes.length > 128000) throw new Error('Il file SSH config supera 128 KB.');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (text.includes('\0') || /-----BEGIN .*PRIVATE KEY-----/.test(text)) throw new Error('Seleziona il file config SSH, non una chiave privata.');
  return text;
}
