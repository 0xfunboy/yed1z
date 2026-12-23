import * as vscode from 'vscode';
import { mkdir, readFile, realpath, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import path from 'node:path';
import type { EditorFolderHandoff, WorkspaceEditorProposal } from '../../src/workbench-types.ts';
import { previewSshImport } from '../../src/workbench-server-import.ts';
import { validFolderName } from '../../src/shared/folder-name.ts';

export function runsOnEditorHost(): boolean {
  return !vscode.env.remoteName || vscode.extensions?.getExtension('funboy.haloforge')?.extensionKind !== vscode.ExtensionKind.UI;
}

function hostFolders() {
  if (!runsOnEditorHost()) return [];
  const folders = vscode.workspace.workspaceFolders ?? [];
  const remote = vscode.env.remoteName ? folders.filter(folder => folder.uri.scheme === 'vscode-remote') : [];
  return remote.length ? remote : folders.filter(folder => folder.uri.scheme === 'file');
}

function activeEditorFolder(folders: readonly vscode.WorkspaceFolder[]) {
  const uri = vscode.window.activeTextEditor?.document.uri;
  const active = uri && vscode.workspace.getWorkspaceFolder(uri);
  return folders.find(folder => active && folder.uri.toString() === active.uri.toString());
}

export function currentEditorFolder(folders = hostFolders()): vscode.WorkspaceFolder | undefined {
  return activeEditorFolder(folders) ?? folders[0];
}

/** A link can point to another workspace folder or to the folder itself. */
export function editorFolderForFile(file: string): vscode.Uri | undefined {
  return hostFolders().find(folder => {
    const relative = path.relative(folder.uri.fsPath,file);
    return relative !== '..' && !relative.startsWith('..'+path.sep) && !path.isAbsolute(relative);
  })?.uri;
}

/** Observes the extension host, never a path or identity supplied by the webview. */
export async function editorFolder(interactive = true): Promise<WorkspaceEditorProposal | undefined> {
  if (!vscode.workspace.isTrusted) throw new Error('Rendi attendibile il workspace prima di associarlo al progetto.');
  const folders = hostFolders();
  if (!folders.length) throw new Error('Apri una cartella in questa finestra di VS Code prima di associarla.');
  const chosen = !interactive || folders.length === 1 ? currentEditorFolder(folders) : activeEditorFolder(folders) ?? (await vscode.window.showQuickPick(folders.map(folder => ({
    label: folder.name, description: folder.uri.fsPath, folder,
  })), { title: 'YED1Z · Cartella dell’editor' }))?.folder;
  if (!chosen) return;
  const canonical = await realpath(chosen.uri.fsPath);
  if (!(await stat(canonical)).isDirectory()) throw new Error('La cartella dell’editor non è disponibile.');
  return { path: canonical, machineIdentity: await editorMachineIdentity() };
}

export async function pickEditorWorkspaceFolder(expectedCurrent?: string): Promise<vscode.Uri | undefined> {
  if (!runsOnEditorHost()) throw new Error('Apri YED1Z nell’host remoto di questa finestra di VS Code.');
  const remote = !!vscode.env.remoteName;
  const current = currentEditorFolder()?.uri;
  if (expectedCurrent !== undefined) {
    if (!current || current.fsPath !== expectedCurrent)
      throw new Error('La cartella aperta in VS Code è cambiata. Sceglila di nuovo.');
    return current;
  }
  const [picked] = await vscode.window.showOpenDialog({
    title: remote ? 'YED1Z · Cartella sul server di VS Code' : 'YED1Z · Cartella su questo computer',
    openLabel: 'Usa questa cartella', canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
    defaultUri: current ?? (remote ? undefined : vscode.Uri.file(homedir())),
  }) ?? [];
  if (!picked) return;
  const onHost = picked.scheme === 'file' ? current?.scheme !== 'vscode-remote'
    : remote && picked.scheme === 'vscode-remote' && !!picked.authority && (current?.scheme !== 'vscode-remote' || picked.authority === current.authority);
  if (!onHost)
    throw new Error('Scegli una cartella del computer che ospita questa finestra di VS Code.');
  return picked;
}

export async function editorMachineIdentity(): Promise<string> {
  let identity: string;
  try { identity = (await readFile('/etc/machine-id', 'utf8')).trim(); }
  catch { throw new Error('Questo host non espone un’identità macchina verificabile. Usa Remote SSH sul server del progetto oppure il selettore cartelle del gateway.'); }
  if (!/^[a-f0-9]{32}$/i.test(identity)) throw new Error('Identità macchina non valida: associazione automatica non disponibile.');
  return 'machine-sha256:' + createHash('sha256').update('yed1z-machine-v1\0' + identity.toLowerCase()).digest('hex');
}

async function openFolder(uri: vscode.Uri): Promise<EditorFolderHandoff> {
  const folders = vscode.workspace.workspaceFolders;
  const current = folders?.length === 1 ? folders[0]?.uri : undefined;
  if (current?.scheme === uri.scheme && current.authority === uri.authority &&
      current.path.replace(/\/+$/u, '') === uri.path.replace(/\/+$/u, '')) return 'unchanged';
  const opened = await vscode.commands.executeCommand('vscode.openFolder', uri, { forceReuseWindow: true });
  return opened === false ? 'cancelled' : 'requested';
}

export async function openVerifiedProjectFolder(directory: string, signal: AbortSignal): Promise<EditorFolderHandoff> {
  if (!runsOnEditorHost()) throw new Error('Apri YED1Z nell’host remoto di questa finestra di VS Code.');
  const canonical = await realpath(directory);
  if (canonical !== directory || !(await stat(canonical)).isDirectory()) throw new Error('La cartella del progetto è cambiata. Riapri la destinazione dalla chat.');
  const remote = vscode.workspace.workspaceFolders?.find(folder => folder.uri.scheme === 'vscode-remote')?.uri;
  signal.throwIfAborted();
  return openFolder(remote ? remote.with({ path: canonical, query: '', fragment: '' }) : vscode.Uri.file(canonical));
}

export async function chooseEditorFolder(signal: AbortSignal): Promise<EditorFolderHandoff> {
  const chosen = await pickEditorWorkspaceFolder();
  if (!chosen || signal.aborted) return 'cancelled';
  return openFolder(chosen);
}

export function supportsLocalProjectFolders(): boolean {
  return !vscode.env.remoteName && !!vscode.UIKind && vscode.env.uiKind === vscode.UIKind.Desktop;
}

export async function chooseLocalProjectFolder(create: boolean, scope?: {root:string;validate:(directory:string,name?:string)=>Promise<void>}, signal?:AbortSignal): Promise<string | undefined> {
  const [picked] = await vscode.window.showOpenDialog({
    title: create ? 'YED1Z · Dove creare la cartella?' : 'YED1Z · Cartella di lavoro su questo PC',
    openLabel: create ? 'Scegli cartella superiore' : 'Usa questa cartella',
    canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
    defaultUri: scope ? vscode.Uri.file(scope.root) : vscode.workspace.workspaceFolders?.find(folder=>folder.uri.scheme==='file')?.uri ?? vscode.Uri.file(homedir()),
  }) ?? [];
  if (!picked) return;
  if (picked.scheme !== 'file' || picked.authority) throw new Error('Scegli una cartella di questo computer.');
  signal?.throwIfAborted();
  await scope?.validate(picked.fsPath);
  // Keep the original path for the final scoped identity and symlink check.
  if (scope && !create) return picked.fsPath;
  const parent = await realpath(picked.fsPath);
  const before = await stat(parent);
  if (!before.isDirectory()) throw new Error('Scegli una cartella di questo computer.');
  if (!create) return parent;
  signal?.throwIfAborted();
  const name = await vscode.window.showInputBox({
    title: 'YED1Z · Nuova cartella', prompt: parent, ignoreFocusOut: true,
    validateInput: value => validFolderName(value) ? undefined : 'Inserisci un nome, senza percorso.',
  });
  if (name === undefined) return;
  if (!validFolderName(name)) throw new Error('Nome cartella non valido.');
  const current = await stat(parent);
  if (await realpath(parent) !== parent || before.dev !== current.dev || before.ino !== current.ino)
    throw new Error('La cartella superiore è cambiata. Sceglila di nuovo.');
  await scope?.validate(parent,name);
  const directory = path.join(parent,name);
  signal?.throwIfAborted();
  await mkdir(directory,{mode:0o700});
  return scope ? directory : await realpath(directory);
}

export async function openLocalProjectFolder(directory: string, signal: AbortSignal): Promise<void> {
  const canonical = await realpath(directory);
  if (canonical !== directory || !(await stat(canonical)).isDirectory()) throw new Error('La cartella salvata è cambiata. Sceglila di nuovo.');
  signal.throwIfAborted();
  const uri = vscode.Uri.file(canonical), folders = vscode.workspace.workspaceFolders ?? [];
  if (!folders.length) { await openFolder(uri); return; }
  if (!folders.some(folder => folder.uri.toString() === uri.toString()) &&
      !vscode.workspace.updateWorkspaceFolders(folders.length,0,{uri}))
    throw new Error('Non è stato possibile aggiungere la cartella all’Explorer.');
  await vscode.commands.executeCommand('workbench.view.explorer');
}

/** Explicit file chooser; never scans keys, follows Include, or runs ProxyCommand. */
export async function importSshConfig(): Promise<string | undefined> {
  if (!vscode.workspace.isTrusted) throw new Error('Rendi attendibile il workspace prima di importare una configurazione SSH.');
  const files = await vscode.window.showOpenDialog({ title: 'YED1Z · Importa alias SSH (solo config, nessuna chiave)', canSelectMany: false, canSelectFiles: true, canSelectFolders: false });
  if (!files?.length) return;
  const bytes = await vscode.workspace.fs.readFile(files[0]!);
  if (bytes.length > 128000) throw new Error('Il file SSH config supera 128 KB.');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (text.includes('\0') || /-----BEGIN .*PRIVATE KEY-----/.test(text)) throw new Error('Seleziona il file config SSH, non una chiave privata.');
  // An SSH config can embed a password in ProxyCommand or SetEnv. Only parsed
  // connection metadata crosses into the webview, including safe diagnostics.
  const preview = previewSshImport(text), lines: string[] = [];
  for (const warning of preview.diagnostics) lines.push('# ' + warning);
  if (preview.diagnostics.some(message => message.startsWith('Include '))) lines.push('Include OMITTED_BY_YED1Z');
  for (const alias of preview.aliases) {
    lines.push('Host ' + alias.alias);
    if (alias.hostname) lines.push('  HostName ' + alias.hostname);
    if (alias.username) lines.push('  User ' + alias.username);
    if (alias.port) lines.push('  Port ' + alias.port);
    if (alias.identityConfigured) lines.push('  IdentityFile CONFIGURED_ON_ORIGINAL_HOST');
    if (alias.proxyJump) lines.push('  ProxyJump ' + alias.proxyJump);
    for (const warning of alias.diagnostics) lines.push('  # ' + warning);
    if (!alias.supported) lines.push('  ProxyCommand OMITTED_BY_YED1Z');
  }
  return lines.join('\n') + '\n';
}
