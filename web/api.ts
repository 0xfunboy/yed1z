import { gatewayTimeoutMs } from './transport-limits.ts';
import type { WorkspaceFile } from '../src/workbench-types.ts';
import type { ControlRoomLink, IdeSurface, IdeSurfaceAvailability, RunEvent } from '../src/contracts.ts';
import type { DesktopRepositories, DesktopRepository, DirectoryListing, EditorFolderHandoff, EditorProjectFolderChoice, LocalProjectFolderAction, WorkspaceEditorProposal } from '../src/workbench-types.ts';
import { translator, type Language } from './language.ts';
import { downloadBytes, downloadFilename, isDeliveryDownload } from './download.ts';
import type { ClaudeSubscriptionModel } from '../src/shared/team-models.ts';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  constructor(message: string, status: number, code = 'request_failed') { super(message); this.status = status; this.code = code; }
}

export type ClaudeHostStatus = 'signed-in' | 'sign-in-required' | 'not-installed' | 'workspace-untrusted' | 'unknown';

export interface ExplorerUploadReceipt { path: string; bytes: number; sha256: string; }

export type DesktopTerminalTarget = { userId: string; path: string } & (
  { choiceId: string; conversationId?: never } | { conversationId: string; choiceId?: never }
);

export interface ServerTerminalTarget {
  userId: string;
  serverId: string;
  targetId: string;
  path: string;
  directoryIdentity?: string;
}

export interface ChatFileTarget {
  userId: string;
  conversationId: string;
  projectId: string;
  path: string;
  serverId?: string;
}

export type DesktopTerminalRequest =
  | { action:'list' }
  | { action:'open'; cols:number; rows:number; relativePath?:string; reuse?:true }
  | { action:'snapshot'|'close'; sessionId:string }
  | { action:'resize'; sessionId:string; cols:number; rows:number }
  | { action:'input'; sessionId:string; data:string };

interface EditorSelection { name: string; content: string; requestId?: string }
export interface ClientApi {
  readonly native: boolean;
  readonly windowedHistory?: boolean;
  getLanguage?(): Language | undefined;
  saveLanguage?(language: Language): void;
  request<T>(method: string, path: string, body?: unknown): Promise<T>;
  subscribe(onEvent: (event: RunEvent) => void, onState?: (connected: boolean) => void): () => void;
  configure?(mode?: 'portal' | 'custom'): void;
  notifyApproval?(english:boolean):void;
  attachSelection?(requestId: string): void;
  openAuth?(url: string): void;
  openCockpit?(path: '/' | '/cockpit'): void;
  downloadFile?(path: string, name: string): Promise<void>;
  saveMedia?(manifestPath: string): Promise<string | undefined>;
  copyText?(text: string): void | Promise<void>;
  openDiff?(text: string): void;
  openExtensions?(): void;
  /** Native UI surfaces belong to the current editor, independently of the selected project. */
  ideSurfaces?(): Promise<IdeSurfaceAvailability[]>;
  openIdeSurface?(surface: IdeSurface): Promise<void>;
  claudeHostStatus?(): Promise<ClaudeHostStatus>;
  onGitHubSessionChange?(handler: () => void): () => void;
  openClaudeSignIn?(): Promise<void>;
  openClaudeSubscription?(model?: ClaudeSubscriptionModel, remoteControl?: boolean): Promise<boolean>;
  openCodexSubscription?(model: string): Promise<boolean>;
  openControlRoom?(context: ControlRoomLink): Promise<void>;
  editorFolder?(interactive?: boolean): Promise<WorkspaceEditorProposal | undefined>;
  chooseEditorProjectFolder?(expectedCurrent?: string): Promise<EditorProjectFolderChoice | undefined>;
  chooseEditorFolder?(): Promise<EditorFolderHandoff>;
  chooseDesktopWorkspace?(action: 'home' | 'choose' | 'restore'): Promise<{ id: string; path: string } | undefined>;
  openDesktopTerminal?(target: DesktopTerminalTarget): Promise<void>;
  openServerTerminal?(target: ServerTerminalTarget): Promise<void>;
  cancelTerminalHandoff?(): void;
  desktopPty?<T>(target: DesktopTerminalTarget, request: DesktopTerminalRequest): Promise<T>;
  onDesktopTerminal?(handler: (event: RunEvent) => void): () => void;
  desktopRepositories?(target: DesktopTerminalTarget, cursor?: string): Promise<DesktopRepositories>;
  openDesktopRepository?(target: DesktopTerminalTarget, id: string, action: DesktopRepository['action'], relativePath: string): Promise<void>;
  desktopFiles?(target: DesktopTerminalTarget, action: 'list'|'file'|'directory'|'open'|'find'|'locate'|'locatePath'|'locateOutput', relativePath: string, cursor?: string): Promise<DirectoryListing | undefined>;
  desktopUpload?(target: DesktopTerminalTarget, relativePath: string, name: string, content: string): Promise<ExplorerUploadReceipt>;
  desktopText?(target: DesktopTerminalTarget, relativePath: string): Promise<WorkspaceFile>;
  desktopImage?(target: DesktopTerminalTarget, relativePath: string): Promise<WorkspaceFile>;
  desktopPreview?(target: DesktopTerminalTarget, relativePath: string, sha256: string): Promise<WorkspaceFile>;
  openChatFile?(target: ChatFileTarget, relativePath: string, line?: number, column?: number, directory?: boolean): Promise<void | {revealed:true}>;
  openDesktopRoot?(path: string): Promise<EditorFolderHandoff>;
  openProjectFolder?(projectId: string): Promise<EditorFolderHandoff>;
  localProjectFolder?(projectId: string, action: LocalProjectFolderAction): Promise<string | undefined>;
  importSshConfig?(): Promise<string | undefined>;
  saveFile?(name: string, content: string, mime?: string): Promise<void>;
  onSelection?(handler: (selection: EditorSelection) => void): () => void;
  onConfigured?(handler: () => void): () => void;
  onHost?(handler: (host: HostContext) => void): () => void;
  dispose?(): void;
}

/** Display-only editor metadata. It never identifies or authorizes a coordinator execution target. */
export interface HostContext {
  endpoint: string;
  host: string;
  workspace?: string;
  scope?: 'editor';
  machine?: string;
  editorMachineIdentity?: string;
  remoteName?: string;
  activeFolder?: string;
  trusted?: boolean;
  workspaceHost?: boolean;
  localFolderPicker?: boolean;
  localServerRoot?: string;
  localUserHome?: string;
  localDevice?: string;
  folders?: Array<{ name: string; path: string; scheme: string }>;
}

function editorHostContext(value: Record<string, unknown>): HostContext | undefined {
  const text = (entry: unknown, maximum: number): entry is string => typeof entry === 'string' && entry.length <= maximum && !entry.includes('\0');
  if (!text(value.host, 512) || !text(value.endpoint, 8192)) return;
  const result: HostContext = { endpoint: value.endpoint, host: value.host, scope: 'editor' };
  if (text(value.workspace, 8192)) result.workspace = value.workspace;
  if (text(value.machine, 256)) result.machine = value.machine;
  if (text(value.remoteName, 128)) result.remoteName = value.remoteName;
  if (text(value.activeFolder, 8192)) result.activeFolder = value.activeFolder;
  if (typeof value.trusted === 'boolean') result.trusted = value.trusted;
  if (typeof value.workspaceHost === 'boolean') result.workspaceHost = value.workspaceHost;
  if (result.workspaceHost && result.trusted && typeof value.editorMachineIdentity === 'string' &&
      /^machine-sha256:[a-f0-9]{64}$/.test(value.editorMachineIdentity)) result.editorMachineIdentity = value.editorMachineIdentity;
  if (text(value.localServerRoot,4096) && text(value.localDevice,64) && /^[a-f0-9]{64}$/.test(value.localDevice)) {
    result.localServerRoot = value.localServerRoot; result.localDevice = value.localDevice;
    if (text(value.localUserHome,4096) && value.localUserHome) result.localUserHome = value.localUserHome;
  }
  if (value.localFolderPicker === true) result.localFolderPicker = true;
  if (Array.isArray(value.folders) && value.folders.length <= 256) {
    result.folders = value.folders.flatMap(folder => {
      if (!folder || typeof folder !== 'object' || Array.isArray(folder)) return [];
      const entry = folder as Record<string, unknown>;
      return text(entry.name, 1024) && text(entry.path, 8192) && text(entry.scheme, 128)
        ? [{ name: entry.name, path: entry.path, scheme: entry.scheme }] : [];
    });
  }
  return result;
}

type VsCodeHandle = {
  postMessage(message: unknown): void;
  getState?(): { language?: unknown; [key: string]: unknown } | undefined;
  setState?(state: Record<string, unknown>): void;
};
type NativeWindow = Window & { acquireVsCodeApi?: () => VsCodeHandle };

export function createApi(win: Window = window): ClientApi {
  const nativeWindow = win as NativeWindow;
  if (typeof nativeWindow.acquireVsCodeApi === 'function') return createNativeApi(win, nativeWindow.acquireVsCodeApi());
  return createBrowserApi(win);
}

export function createBrowserApi(win: Window): ClientApi {
  const t = translator(win.document);
  return {
    native: false, windowedHistory: true,
    async request<T>(method: string, path: string, body?: unknown): Promise<T> {
      assertApiPath(path);
      // Match the VS Code request budget, including the response body. A
      // lost attachment or submission response must not block the composer.
      const controller = new AbortController();
      const timer = setTimeout(()=>controller.abort(),gatewayTimeoutMs(method,path));
      try {
        const response = await win.fetch(path, { signal:controller.signal, method, credentials: 'same-origin', redirect: 'error',
          ...(method === 'PATCH' && path === '/api/me/position' ? { keepalive: true } : {}),
          headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
        const data = await response.json().catch(() => undefined) as Record<string, unknown> | undefined;
        if (!response.ok) throw new ApiError(typeof data?.error === 'string' ? data.error : t`Richiesta non riuscita (${response.status}).`, response.status,
          typeof data?.code === 'string' ? data.code : undefined);
        if (data===undefined) throw new ApiError(t`Richiesta non riuscita (${response.status}).`,response.status,'invalid_response');
        return data as T;
      } catch(error) {
        if(controller.signal.aborted) throw new ApiError(t('Il server non ha risposto in tempo. Verifica lo stato prima di ripetere un’operazione.'),504,'timeout');
        throw error;
      } finally { clearTimeout(timer); }
    },
    async downloadFile(path, name) {
      if (!isDeliveryDownload(path)) throw new Error(t('Percorso di download non valido.'));
      const response = await win.fetch(path, { credentials: 'same-origin', redirect: 'error' });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new ApiError(typeof error.error === 'string' ? error.error : t('Download non riuscito.'), response.status);
      }
      const data = await downloadBytes(response);
      const url = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }));
      const link = win.document.createElement('a');
      link.href = url; link.download = downloadFilename(name);
      win.document.body.append(link);
      link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    subscribe(onEvent, onState) {
      let lastEventId = 0;
      let closed = false;
      const source = new (win as Window & { EventSource: typeof EventSource }).EventSource('/api/events');
      source.onopen = () => { if (!closed) onState?.(true); };
      source.onerror = () => { if (!closed) onState?.(false); };
      source.onmessage = event => {
        if (closed) return;
        try {
          const parsed = JSON.parse(event.data) as RunEvent;
          if (!parsed || typeof parsed.type !== 'string' || !Number.isSafeInteger(parsed.id)) return;
          if (parsed.id <= lastEventId && parsed.id !== 0) return;
          if (parsed.id > 0) lastEventId = parsed.id;
          onEvent(parsed);
        } catch { /* Invalid data cannot become UI markup or commands. */ }
      };
      return () => { closed = true; source.close(); };
    },
  };
}

export function createNativeApi(win: Window, host: VsCodeHandle): ClientApi {
  const t = translator(win.document);
  let sequence = 0;
  const requests = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void; timeout: ReturnType<typeof setTimeout> }>();
  const events = new Set<(event: RunEvent) => void>();
  const terminalEvents = new Set<(event: RunEvent) => void>();
  const selections = new Set<(selection: EditorSelection) => void>();
  const configured = new Set<() => void>();
  const github = new Set<() => void>();
  const states = new Set<(connected: boolean) => void>();
  const hosts = new Set<(host: HostContext) => void>();
  let hostContext: HostContext | undefined;
  let saving: { resolve: () => void; reject: (error: Error) => void } | undefined;
  const listener = (message: MessageEvent) => {
    const value = message.data;
    if (!value || typeof value !== 'object') return;
    if (value.type === 'api.result' && typeof value.id === 'string') {
      const pending = requests.get(value.id); if (!pending) return;
      requests.delete(value.id); clearTimeout(pending.timeout);
      if (value.ok) pending.resolve(value.data);
      else pending.reject(new ApiError(value.data?.error ?? value.error ?? t('Richiesta non riuscita.'), Number(value.status) || 500, value.data?.code));
    } else if (value.type === 'desktop-terminal-event' && (value.event?.type === 'terminal.output' || value.event?.type === 'terminal.closed' || value.event?.type === 'terminal.idle')) {
      for (const handler of terminalEvents) handler(value.event);
    } else if (value.type === 'event' && value.event && typeof value.event.type === 'string') {
      for (const handler of events) handler(value.event as RunEvent);
      for (const handler of states) handler(true);
    } else if (value.type === 'github-session-changed') {
      for (const handler of github) handler();
    } else if (value.type === 'configured') {
      for (const handler of configured) handler();
    } else if (value.type === 'selection' && typeof value.name === 'string' && typeof value.content === 'string') {
      if (value.requestId !== undefined && typeof value.requestId !== 'string') return;
      for (const handler of selections) handler({ name: value.name, content: value.content,
        ...(value.requestId !== undefined && {requestId: value.requestId}) });
    } else if (value.type === 'connection' && typeof value.connected === 'boolean') {
      for (const handler of states) handler(value.connected);
    } else if (value.type === 'host-context') {
      const context = editorHostContext(value);
      if (!context) return;
      hostContext = context;
      for (const handler of hosts) handler(context);
    } else if (value.type === 'savedFile' && saving) {
      const pending = saving; saving = undefined;
      if (value.ok) pending.resolve(); else pending.reject(new Error(value.error ?? t('Esportazione non riuscita.')));
    }
  };
  win.addEventListener('message', listener);
  function hostRequest<T>(message: Record<string, unknown>): Promise<T> {
    const id = `ui-${++sequence}`;
    return new Promise<T>((resolve, reject) => {
      const timeout = setTimeout(() => { requests.delete(id); reject(new ApiError(t('Il server non ha risposto in tempo. Verifica lo stato prima di ripetere un’operazione.'), 504, 'timeout')); }, gatewayTimeoutMs(message.method, message.path));
      requests.set(id, { resolve: value => resolve(value as T), reject, timeout });
      host.postMessage({ ...message, id });
    });
  }
  return {
    native: true, windowedHistory: true,
    getLanguage() {
      const language = host.getState?.()?.language;
      return language === 'it' || language === 'en' ? language : undefined;
    },
    saveLanguage(language) { host.setState?.({ ...host.getState?.(), language }); },
    request<T>(method: string, path: string, body?: unknown): Promise<T> {
      assertApiPath(path);
      return hostRequest<T>({ type: 'api', method, path, ...(body === undefined ? {} : { body }) });
    },
    downloadFile(path, name) {
      if (!isDeliveryDownload(path)) return Promise.reject(new Error(t('Percorso di download non valido.')));
      return hostRequest<void>({ type: 'downloadFile', path, name });
    },
    saveMedia: path => hostRequest<string | undefined>({ type: 'saveMedia', path }),
    subscribe(onEvent, onState) {
      events.add(onEvent); if (onState) states.add(onState);
      host.postMessage({ type: 'subscribe' });
      return () => { events.delete(onEvent); if (onState) states.delete(onState); if (!events.size) host.postMessage({ type: 'unsubscribe' }); };
    },
    configure: mode => host.postMessage({ type: 'configure', portal:mode === 'portal' }),
    notifyApproval: english=>host.postMessage({type:'notifyApproval',english}),
    attachSelection: requestId => host.postMessage({ type: 'attachSelection', requestId }),
    openAuth: url => host.postMessage({ type: 'openAuth', url }),
    openCockpit: path => host.postMessage({ type: 'openCockpit', path }),
    copyText: text => hostRequest<void>({ type: 'copyText', text }),
    openDiff: text => host.postMessage({ type: 'openDiff', text }),
    openExtensions: () => host.postMessage({ type: 'openExtensions' }),
    ideSurfaces: () => hostRequest<IdeSurfaceAvailability[]>({ type: 'ideSurfaces' }),
    openIdeSurface: surface => hostRequest<void>({ type: 'openIdeSurface', surface }),
    claudeHostStatus: () => hostRequest<ClaudeHostStatus>({ type: 'claudeHostStatus' }),
    openClaudeSignIn: () => hostRequest<void>({ type: 'openClaudeSignIn' }),
    openClaudeSubscription: (model, remoteControl) => hostRequest<boolean>({ type: 'openClaudeSubscription', model, ...(remoteControl ? { remoteControl: true } : {}) }),
    openCodexSubscription: model => hostRequest<boolean>({ type: 'openCodexSubscription', model }),
    openControlRoom: context => hostRequest<void>({ type: 'openControlRoom', context }),
    editorFolder: (interactive = true) => hostRequest<WorkspaceEditorProposal | undefined>({ type: 'editorFolder', interactive }),
    chooseEditorProjectFolder: expectedCurrent => hostRequest<EditorProjectFolderChoice | undefined>({ type: 'chooseEditorProjectFolder', expectedCurrent }),
    chooseEditorFolder: () => hostRequest<EditorFolderHandoff>({ type: 'chooseEditorFolder' }),
    chooseDesktopWorkspace: action => hostRequest<{ id: string; path: string } | undefined>({ type:'chooseDesktopWorkspace', action }),
    openDesktopTerminal: target => hostRequest<void>({ type: 'openDesktopTerminal', target }),
    openServerTerminal: target => hostRequest<void>({ type: 'openServerTerminal', target }),
    cancelTerminalHandoff: () => { host.postMessage({type:'cancelTerminalHandoff'}); },
    desktopPty: <T>(target: DesktopTerminalTarget, request: DesktopTerminalRequest) => hostRequest<T>({ ...request, type:'desktopPty', target }),
    onDesktopTerminal(handler) { terminalEvents.add(handler); return () => terminalEvents.delete(handler); },
    desktopRepositories: (target,cursor) => hostRequest<DesktopRepositories>({type:'desktopGit', target, action:'scan',cursor}),
    openDesktopRepository: (target, repositoryId, action, relativePath) => hostRequest<void>({type:'desktopGit', target, repositoryId, action, relativePath}),
    desktopFiles: (target, action, relativePath, cursor) => hostRequest({ type:'desktopFiles', target, action, relativePath, cursor }),
    desktopUpload: (target, relativePath, name, content) => hostRequest({ type:'desktopFiles', target, action:'upload', relativePath, name, content }),
    desktopText: (target, relativePath) => hostRequest({ type:'desktopFiles', target, action:'text', relativePath }),
    desktopImage: (target, relativePath) => hostRequest({ type:'desktopFiles', target, action:'image', relativePath }),
    desktopPreview: (target, relativePath, sha256) => hostRequest({ type:'desktopFiles', target, action:'preview', relativePath, sha256 }),
    openChatFile: (target, relativePath, line, column, directory) => hostRequest<void | {revealed:true}>({ type:'openChatFile', target, relativePath, line, column, ...(directory ? {directory:true} : {}) }),
    openDesktopRoot: path => hostRequest<EditorFolderHandoff>({ type: 'openDesktopRoot', path }),
    openProjectFolder: projectId => hostRequest<EditorFolderHandoff>({ type: 'openProjectFolder', projectId }),
    localProjectFolder: (projectId, action) => hostRequest<string | undefined>({ type: 'localProjectFolder', projectId, action }),
    importSshConfig: () => hostRequest<string | undefined>({ type: 'importSshConfig' }),
    saveFile(name, content, mime) {
      if (saving) return Promise.reject(new Error(t('Completa prima l’esportazione in corso.')));
      return new Promise<void>((resolve, reject) => { saving = { resolve, reject }; host.postMessage({ type: 'saveFile', name, content, mime }); });
    },
    onSelection(handler) { selections.add(handler); return () => selections.delete(handler); },
    onConfigured(handler) { configured.add(handler); return () => configured.delete(handler); },
    onGitHubSessionChange(handler) { github.add(handler); return () => github.delete(handler); },
    onHost(handler) { hosts.add(handler); if (hostContext) handler(hostContext); else host.postMessage({ type: 'host-context' }); return () => hosts.delete(handler); },
    dispose() {
      win.removeEventListener('message', listener);
      for (const request of requests.values()) { clearTimeout(request.timeout); request.reject(new ApiError(t('La vista è stata chiusa.'), 499, 'closed')); }
      requests.clear(); events.clear(); terminalEvents.clear(); selections.clear(); states.clear(); configured.clear(); hosts.clear(); github.clear();
      saving?.reject(new Error(t('La vista è stata chiusa.'))); saving = undefined;
      host.postMessage({ type: 'unsubscribe' });
    },
  };
}

function assertApiPath(path: string): void {
  if (!path.startsWith('/api/') || path.startsWith('//') || path.includes('\\') || /[\u0000-\u001f]/.test(path)) throw new Error('Percorso API non valido.');
}
