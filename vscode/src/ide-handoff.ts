import * as vscode from 'vscode';
import type { ControlRoomLink, IdeSurface, IdeSurfaceAvailability } from '../../src/contracts.ts';
import { gatewayUrl } from './client.ts';

// Official VS Code view IDs, checked again against the running editor's command registry.
// microsoft/vscode: contrib/{files,scm}/common/{files,scm}.ts and
// contrib/remote/browser/remoteExplorer.ts. No URI or command argument comes from the webview.
const surfaces: Readonly<Record<IdeSurface, string>> = Object.freeze({
  explorer: 'workbench.view.explorer',
  sourceControl: 'workbench.view.scm',
  remoteExplorer: 'workbench.view.remote',
});

export class IdeHandoffError extends Error {
  constructor(public readonly code: string, message: string) { super(message); }
}

export async function ideSurfaces(): Promise<IdeSurfaceAvailability[]> {
  let commands: Set<string>;
  try { commands = new Set(await vscode.commands.getCommands(true)); }
  catch { throw new IdeHandoffError('editor_unavailable', 'Impossibile verificare le viste disponibili in questa finestra di VS Code.'); }
  return (Object.keys(surfaces) as IdeSurface[]).map(surface => commands.has(surfaces[surface])
    ? { surface, available: true }
    : { surface, available: false, reason: 'command-unavailable' });
}

export async function openIdeSurface(value: unknown): Promise<void> {
  if (typeof value !== 'string' || !Object.hasOwn(surfaces, value)) {
    throw new IdeHandoffError('invalid_editor_surface', 'Vista dell’editor non consentita.');
  }
  const surface = value as IdeSurface;
  if (!(await ideSurfaces()).find(item => item.surface === surface)?.available) {
    throw new IdeHandoffError('editor_surface_unavailable', surface === 'remoteExplorer'
      ? 'Remote Explorer non è disponibile in questa finestra. Verifica l’installazione e l’attivazione dell’estensione Remote Development in VS Code.'
      : 'Questa vista non è disponibile nella finestra corrente di VS Code.');
  }
  try { await vscode.commands.executeCommand(surfaces[surface]); }
  catch { throw new IdeHandoffError('editor_surface_unavailable', 'La vista non è più disponibile nella finestra corrente di VS Code.'); }
}

export function controlRoomUrl(endpoint: string, value: unknown): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new IdeHandoffError('invalid_portal_link', 'Destinazione Control Room non valida.');
  const context = value as Record<string, unknown>;
  if (Object.keys(context).some(key => key !== 'view' && key !== 'projectId') ||
      !['workspace', 'servers', 'control'].includes(String(context.view)) || typeof context.view !== 'string' ||
      context.projectId !== undefined && (typeof context.projectId !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/.test(context.projectId))) {
    throw new IdeHandoffError('invalid_portal_link', 'Destinazione Control Room non valida.');
  }
  const link = context as unknown as ControlRoomLink;
  const fragment = new URLSearchParams({ view: link.view, ...(link.projectId ? { project: link.projectId } : {}) });
  // The browser authenticates independently. Never include the editor's key or local paths.
  return `${gatewayUrl(endpoint)}/control#${fragment}`;
}

export async function openControlRoom(endpoint: string, context: unknown): Promise<void> {
  const url = controlRoomUrl(endpoint, context);
  try {
    if (!await vscode.env.openExternal(vscode.Uri.parse(url))) throw new Error();
  } catch { throw new IdeHandoffError('portal_unavailable', 'Impossibile aprire Control Room nel browser.'); }
}
