import { AppError } from '../../src/util.ts';
import { NativeTerminals } from './native-terminal.ts';
import { gatewayTimeoutMs } from '../../web/transport-limits.ts';
import * as vscode from 'vscode';
import { createHash, randomBytes } from 'node:crypto';
import { homedir, hostname } from 'node:os';
import path from 'node:path';
import type { HostContext } from '../../web/api.ts';
import { downloadBytes, downloadFilename, isDeliveryDownload } from '../../web/download.ts';
import { GatewayClient, apiPath, boundedJson, consumeEvents, gatewayUrl } from './client.ts';
import { chooseEditorFolder, chooseLocalProjectFolder, currentEditorFolder, editorFolder, editorMachineIdentity, importSshConfig, openLocalProjectFolder, openVerifiedProjectFolder, runsOnEditorHost, supportsLocalProjectFolders } from './workbench-host.ts';
import { IdeHandoffError, ideSurfaces, openControlRoom, openIdeSurface } from './ide-handoff.ts';
import { claudeHostStatus, openClaudeSignIn, openPersonalCli } from './personal-cli.ts';
import { EditorSessions, guardSettings, observeRegisteredDirectory } from './editor-session.ts';
import { editorGitHubIdentity } from './github-identity.ts';
import { DesktopTerminals } from './desktop-terminal.ts';
import { desktopFiles, desktopImage, desktopPreview, desktopText } from './desktop-files.ts';
import { ChatFiles, chatFileFailure } from './chat-file.ts';
import { desktopUpload } from './desktop-upload.ts';
import { openUploadPanel } from './explorer-upload.ts';
import { desktopGit } from './desktop-git.ts';
import { saveMedia } from './media.ts';
import { registerUpdates } from './updates.ts';
import { binaryAttachmentMime, rasterBytes } from '../../src/shared/attachment-formats.ts';
import type { Bootstrap, Project } from '../../src/contracts.ts';

const portal = 'https://portal.example.invalid';
const keyName=(endpoint:string)=>'yed1z.gateway.'+createHash('sha256').update(endpoint).digest('hex');
class GatewayNotConfigured extends Error {}

function connectionProblem(endpoint: string): string {
  if (vscode.env.remoteName && /^(?:localhost|127(?:\.\d+){3}|\[::1\])$/.test(new URL(endpoint).hostname)) {
    return 'Il gateway locale non risponde sulla macchina remota. Puoi collegarti direttamente a portal.example.invalid.';
  }
  return endpoint === portal ? 'VS Code non riesce a raggiungere portal.example.invalid. Controlla la connessione e riprova.'
    : 'Il gateway configurato non risponde. Riprova o scegli un’altra connessione.';
}

export class CommandView implements vscode.WebviewViewProvider,vscode.Disposable{
  private view?:vscode.WebviewView;
  private requests=new Map<string,AbortController>();
  private stream?:AbortController;
  private configurePromise?:Promise<void>;
  private readonly context:vscode.ExtensionContext;
  private readonly hostSubscription:vscode.Disposable;
  private hostRequest=0;
  private readonly editorSessions:EditorSessions;
  private readonly chatFiles = new ChatFiles();
  private chatFileRequest = 0;
  private terminalRequest = 0;
  private panelLifetime = new AbortController();
  private folderOpen?: AbortController;
  private readonly nativeTerminals = new NativeTerminals();
  private readonly terminals: DesktopTerminals;
  constructor(context:vscode.ExtensionContext){
    this.context=context;
    this.editorSessions=new EditorSessions(context);
    this.terminals = new DesktopTerminals(this.editorSessions, event => {
      void this.post({type:'desktop-terminal-event',event});
    });
    this.hostSubscription=vscode.workspace.onDidChangeWorkspaceFolders(()=>{void this.postHost();});
    const activeEditor = vscode.window.onDidChangeActiveTextEditor?.(() => { void this.postHost(); });
    if (activeEditor) context.subscriptions.push(activeEditor);
    const trust = vscode.workspace.onDidGrantWorkspaceTrust?.(() => { void this.postHost(); });
    if (trust) context.subscriptions.push(trust);
    const github = vscode.authentication?.onDidChangeSessions?.(event => {
      if (event.provider.id === 'github') void this.post({type:'github-session-changed'});
    });
    if (github) context.subscriptions.push(github);
    const secretChanges = context.secrets.onDidChange?.(event => {
      if (event.key === keyName(this.endpoint())) { this.resetHandoffs(); this.terminals.dispose(); this.editorSessions.dispose(); }
    });
    if (secretChanges) context.subscriptions.push(secretChanges);
  }
  private endpoint(){return this.context.globalState.get<string>('yed1z.endpoint',portal);}
  private post(message:unknown){return this.view?.webview.postMessage(message);}
  private async postHost(){
    const request=++this.hostRequest;
    const view=this.view;
    if(!view)return;
    const folders = (vscode.workspace.workspaceFolders ?? []).map(folder => ({
      name: folder.name,
      path: ['file', 'vscode-remote'].includes(folder.uri.scheme) ? folder.uri.fsPath : folder.uri.path,
      scheme: folder.uri.scheme,
    }));
    const workspace = folders.map(folder => folder.name).join(', ');
    const host = vscode.env.remoteName ? `Host remoto (${vscode.env.remoteName})` : 'Host locale';
    // This is the extension host, not a trusted SSH alias or an execution target.
    let machine: string | undefined;
    try { machine = hostname(); } catch { /* Display metadata must not block the panel. */ }
    const activeFolder = currentEditorFolder()?.uri.fsPath;
    const identity = vscode.workspace.isTrusted && runsOnEditorHost() &&
      (vscode.env.remoteName === 'ssh-remote' || supportsLocalProjectFolders())
      ? await editorMachineIdentity().catch(() => undefined) : undefined;
    const context: HostContext = { endpoint:this.endpoint(),host,workspace,scope:'editor',folders,trusted:vscode.workspace.isTrusted,workspaceHost:runsOnEditorHost(),
      ...(identity ? {editorMachineIdentity:identity} : {}),
      ...(supportsLocalProjectFolders() ? {localFolderPicker:true} : {}),
      ...await this.editorSessions.desktop().catch(()=>undefined),
      ...(activeFolder ? { activeFolder } : {}),
      ...(machine ? { machine } : {}), ...(vscode.env.remoteName ? { remoteName:vscode.env.remoteName } : {}) };
    // Machine and desktop probes can complete out of order on Remote SSH.
    if(request===this.hostRequest && this.view===view)return this.post({type:'host-context',...context});
  }
  async resolveWebviewView(view:vscode.WebviewView){
    if (this.view && this.view !== view) { this.view=undefined; this.abortAll(); }
    this.view=view;const assets=vscode.Uri.joinPath(this.context.extensionUri,'web');
    const subscription=view.webview.onDidReceiveMessage(raw=>{if (this.view===view) void this.message(raw);});
    view.onDidDispose(()=>{subscription.dispose();if(this.view===view){this.view=undefined;this.abortAll();}});
    view.webview.options={enableScripts:true,localResourceRoots:[assets]};
    const raw=Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(assets,'index.html'))).toString('utf8');
    const nonce=randomBytes(18).toString('base64');
    const csp=`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${view.webview.cspSource} data:; media-src data:; font-src ${view.webview.cspSource}; style-src ${view.webview.cspSource}; style-src-attr 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'none'; form-action 'none'; base-uri 'none';">`;
    view.webview.html=raw.replace(/<meta\s+http-equiv=["']Content-Security-Policy["'][^>]*>/gi,'').replace(/<head(?:\s[^>]*)?>/i,match=>match+csp)
      .replace(/(href|src)="(?:\/|\.\/)?(?:assets\/|web\/)?(app\.js|style\.css|favicon\.svg|logo\.png)(\?v=[a-f0-9]{16})?"/g,(_all,attribute:string,file:string,version?:string)=>`${attribute}="${view.webview.asWebviewUri(vscode.Uri.joinPath(assets,file))}${version ?? ''}"`)
      .replace(/<script\b/g,`<script nonce="${nonce}"`);
  }
  private resetHandoffs(){
    ++this.hostRequest;
    ++this.chatFileRequest;
    ++this.terminalRequest;
    this.nativeTerminals.clear();
    this.panelLifetime.abort();
    this.panelLifetime=new AbortController();
    this.folderOpen=undefined;
  }
  private abortAll(){
    this.resetHandoffs();
    this.terminals.dispose();
    for(const controller of this.requests.values())controller.abort();
    this.requests.clear();
    this.stream?.abort();
    this.stream=undefined;
  }
  private nextFolderOpen(){
    // A delayed SSH proof or picker must never undo a newer window change.
    this.folderOpen?.abort();
    this.folderOpen=new AbortController();
    return AbortSignal.any([this.panelLifetime.signal,this.folderOpen.signal]);
  }
  private async client(){const endpoint=this.endpoint(),token=await this.context.secrets.get(keyName(endpoint));if(!token)throw new GatewayNotConfigured('Accedi a YED1Z con la tua chiave personale.');return new GatewayClient(endpoint,token);}
  private async openDesktopRoot(path: unknown, signal: AbortSignal) {
    const opened = await openVerifiedProjectFolder(await this.editorSessions.desktopPath(path),signal);
    if (!signal.aborted && opened === 'unchanged') await vscode.commands.executeCommand('workbench.view.explorer');
    return opened;
  }
  private async openProjectFolder(value: unknown, signal: AbortSignal) {
    if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/u.test(value)) throw new Error('Progetto non valido.');
    const client = await this.client();
    const linked = await this.editorSessions.folder(client,value);
    signal.throwIfAborted();
    if (linked) return openVerifiedProjectFolder(linked,signal);
    const response = await client.request('POST', `/api/projects/${value}/workspace/editor`,
      { machineIdentity: await editorMachineIdentity() }, AbortSignal.any([signal,AbortSignal.timeout(35_000)]));
    const directory = await boundedJson(response) as { path?: string; error?: string } | null;
    if (!response.ok || typeof directory?.path !== 'string')
      throw new Error(directory?.error || 'La cartella del progetto non è disponibile da questa finestra. Controlla la connessione Remote SSH.');
    return openVerifiedProjectFolder(directory.path,signal);
  }
  private async localProjectFolder(projectId: unknown, action: unknown, signal: AbortSignal): Promise<string | undefined> {
    if (!supportsLocalProjectFolders()) throw new Error('Apri YED1Z in una finestra VS Code locale per scegliere una cartella del PC.');
    if (typeof projectId !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/u.test(projectId) ||
        typeof action !== 'string' || !['get','choose','create','open'].includes(action)) throw new Error('Progetto o azione non valida.');
    const endpoint = this.endpoint(), authKey = keyName(endpoint), token = await this.context.secrets.get(authKey);
    if (!token) throw new GatewayNotConfigured('Accedi a YED1Z con la tua chiave personale.');
    const response = await new GatewayClient(endpoint,token).request('GET', `/api/projects/${projectId}/local-editor`,
      undefined,AbortSignal.any([signal,AbortSignal.timeout(15000)]));
    const access = await boundedJson(response) as { userId?:string; canChoose?:boolean; error?:string } | null;
    if (!response.ok || !access?.userId) throw new Error(access?.error || 'Progetto non disponibile.');
    const pref = 'yed1z.localProjectFolder.' + createHash('sha256').update(JSON.stringify([endpoint,access.userId,projectId])).digest('hex');
    const checkSession = async () => {
      if (this.endpoint() !== endpoint || await this.context.secrets.get(authKey) !== token || signal.aborted) throw new Error('L’accesso a YED1Z è cambiato. Ripeti la scelta.');
    };
    await checkSession();
    const saved = this.context.globalState.get<string | undefined>(pref,undefined);
    if (action === 'get') return saved;
    if (action === 'open') {
      if (saved) await openLocalProjectFolder(saved,signal);
      return saved;
    }
    if (access.canChoose !== true) throw new Error('La scelta di una cartella su questo PC richiede un progetto senza destinazione e il permesso di scrittura.');
    const selected = await chooseLocalProjectFolder(action === 'create',undefined,signal);
    if (selected === undefined) return saved;
    await checkSession();
    await this.context.globalState.update(pref,selected);
    return selected;
  }
  private async message(raw:unknown):Promise<void>{
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return;const message=raw as Record<string,unknown>;
    // Native dialogs can outlive a logout, gateway change or webview reload.
    // Request IDs are local to the panel, so only answer the initiating session.
    const lifetime=this.panelLifetime.signal;
    const reply=(value:unknown)=>lifetime.aborted ? undefined : this.post(value);
    if(message.type==='configure'){await this.configure(message.portal === true ? 'portal' : 'custom');return;}
    if(message.type==='host-context'){await this.postHost();return;}
    if (message.type === 'chooseEditorProjectFolder' && typeof message.id === 'string' && message.id.length <= 120) {
      try {
        const expected = message.expectedCurrent;
        if (expected !== undefined && (typeof expected !== 'string' || expected.length > 8192 || expected.includes('\0')))
          throw new Error('Percorso della cartella aperta non valido.');
        const client = await this.client();
        const data = await this.editorSessions.choose(client, expected);
        await reply({type:'api.result',id:message.id,ok:true,status:200,data});
      } catch (error) {
        await reply({type:'api.result',id:message.id,ok:false,status:400,data:{error:error instanceof Error ? error.message : 'Scelta cartella non riuscita.'}});
      }
      return;
    }
    if (message.type === 'claudeHostStatus' && typeof message.id === 'string' && message.id.length <= 120) {
      const data = await claudeHostStatus().catch(() => 'unknown');
      await reply({ type: 'api.result', id: message.id, ok: true, status: 200, data });
      return;
    }
    if (message.type === 'openClaudeSignIn' && typeof message.id === 'string' && message.id.length <= 120) {
      try {
        await openClaudeSignIn();
        await reply({ type: 'api.result', id: message.id, ok: true, status: 200 });
      } catch (error) {
        await reply({ type: 'api.result', id: message.id, ok: false, status: 400, data: { error: error instanceof Error ? error.message : 'Apertura del terminale non riuscita.' } });
      }
      return;
    }
    if ((message.type === 'openClaudeSubscription' || message.type === 'openCodexSubscription') &&
        typeof message.id === 'string' && message.id.length <= 120) {
      try {
        const claude = message.type === 'openClaudeSubscription';
        if (message.remoteControl !== undefined && (!claude || typeof message.remoteControl !== 'boolean'))
          throw new Error('Opzione Controllo remoto non valida.');
        const opened = await openPersonalCli(claude ? 'claude' : 'codex', message.model, message.remoteControl === true);
        await reply({ type: 'api.result', id: message.id, ok: true, status: 200, data: opened });
      } catch (error) {
        await reply({ type: 'api.result', id: message.id, ok: false, status: 400, data: {
          error: error instanceof Error ? error.message : 'Apertura del terminale non riuscita.',
        } });
      }
      return;
    }
    if (['ideSurfaces', 'openIdeSurface', 'openControlRoom'].includes(String(message.type)) && typeof message.id === 'string' && message.id.length <= 120) {
      try {
        const data = message.type === 'ideSurfaces' ? await ideSurfaces()
          : message.type === 'openIdeSurface' ? await openIdeSurface(message.surface)
          : await openControlRoom(this.endpoint(), message.context);
        await reply({type:'api.result',id:message.id,ok:true,status:200,data});
      } catch (error) {
        await reply({type:'api.result',id:message.id,ok:false,status:400,data:{
          code:error instanceof IdeHandoffError ? error.code : 'editor_handoff',
          error:error instanceof IdeHandoffError ? error.message : 'Apertura della vista non riuscita.',
        }});
      }
      return;
    }
    if(message.type==='openExtensions'){await vscode.commands.executeCommand('workbench.view.extensions');return;}
    if (message.type === 'cancelTerminalHandoff') { ++this.terminalRequest; return; }
    const nativeTerminal = message.type === 'openDesktopTerminal' || message.type === 'openServerTerminal';
    if ((nativeTerminal || message.type === 'desktopPty' || message.type === 'desktopFiles' || message.type === 'desktopGit' || message.type === 'openChatFile') && typeof message.id === 'string' && message.id.length <= 120) {
      const view = this.view;
      const request = message.type === 'openChatFile' ? ++this.chatFileRequest : nativeTerminal ? ++this.terminalRequest : undefined;
      try {
        const client = await this.client();
        if (lifetime.aborted || !view || this.view !== view || !vscode.workspace.isTrusted) throw new Error('Apri una finestra attendibile di VS Code.');
        let data: unknown;
        if (message.type === 'openChatFile')
          data = await this.chatFiles.open(client,this.editorSessions,message,
            ()=>this.view===view && client.endpoint===this.endpoint() && request===this.chatFileRequest);
        else if (nativeTerminal)
          await this.nativeTerminals.open(client,this.editorSessions,message.type === 'openServerTerminal',message.target,
            ()=>this.view===view && client.endpoint===this.endpoint() && request===this.terminalRequest);
        else if (message.type === 'desktopPty') data = await this.terminals.request(client,message.target,message.action,message);
        else {
          const root = await this.editorSessions.authorizeDesktopTarget(client,message.target);
          const target = message.target as {userId:string; choiceId?:string};
          const current = () => !lifetime.aborted && this.view===view && this.editorSessions.desktopTargetCurrent(client.endpoint,target.userId,target.choiceId);
          if (message.type === 'desktopGit') {
            data = await desktopGit(vscode,root,message.action,message.repositoryId,current,
              message.action === 'scan' ? message.cursor : message.relativePath);
          } else if (message.type === 'desktopFiles' && message.action === 'upload') {
            data = await desktopUpload(root, message.relativePath, message.name, message.content,
              () => current() && client.endpoint === this.endpoint(), guardSettings);
          } else if (message.action === 'image' || message.action === 'preview' || message.action === 'text') {
            data = message.action === 'text' ? await desktopText(root,message.relativePath)
              : message.action === 'image' ? await desktopImage(root,message.relativePath)
              : await desktopPreview(root,message.relativePath,message.sha256);
            if (!current()) throw new Error('La cartella è cambiata. Aggiorna la vista.');
          } else {
            data = await desktopFiles(root,message.action,message.relativePath,message.cursor);
            if (data && !current()) throw new Error('La cartella è cambiata. Aggiorna la vista.');
          }
        }
        if (this.view === view) await reply({type:'api.result',id:message.id,ok:true,status:200,data});
      } catch (error) {
        if (message.type === 'openChatFile') {
          if (this.view === view) await reply({type:'api.result',id:message.id,ok:false,status:400,
            data:chatFileFailure(error)});
          return;
        }
        const upload = message.type === 'desktopFiles' && message.action === 'upload' && error instanceof AppError ? error : undefined;
        if (this.view === view) await reply({type:'api.result',id:message.id,ok:false,status:upload?.status ?? 400,
          data:{code:upload?.code ?? 'desktop_workspace',error:error instanceof Error ? error.message : 'Operazione locale non riuscita.'}});
      }
      return;
    }
    if((message.type==='editorFolder'||message.type==='importSshConfig'||message.type==='chooseEditorFolder'||message.type==='chooseDesktopWorkspace'||message.type==='openDesktopRoot'||message.type==='openProjectFolder'||message.type==='localProjectFolder')&&typeof message.id==='string'&&message.id.length<=120){
      const opening=message.type==='openDesktopRoot' || message.type==='openProjectFolder' || message.type==='chooseEditorFolder' ||
        message.type==='localProjectFolder' && message.action==='open';
      const signal=opening ? this.nextFolderOpen() : lifetime;
      try { const data = message.type === 'localProjectFolder' ? await this.localProjectFolder(message.projectId,message.action,signal)
        : message.type === 'chooseDesktopWorkspace' ? await this.editorSessions.chooseDesktopWorkspace(await this.client(),message.action)
        : message.type === 'openDesktopRoot' ? await this.openDesktopRoot(message.path,signal)
        : message.type === 'openProjectFolder' ? await this.openProjectFolder(message.projectId,signal)
        : message.type === 'chooseEditorFolder' ? await chooseEditorFolder(signal)
        : message.type === 'editorFolder' ? await editorFolder(message.interactive !== false) : await importSshConfig();
        await reply({type:'api.result',id:message.id,ok:true,status:200,data}); }
      catch(error){
        if (opening && signal.aborted) {
          await reply({type:'api.result',id:message.id,ok:true,status:200,data:message.type==='localProjectFolder' ? undefined : 'cancelled'});
          return;
        }
        await reply({type:'api.result',id:message.id,ok:false,status:400,data:{code:'editor_observation',error:error instanceof Error?error.message:'Osservazione dell’editor non riuscita.'}});}
      return;
    }
    if(message.type==='open-portal'){await this.openPortal();return;}
    if (message.type === 'openCockpit') {
      const path = message.path === '/' ? '/' : '/cockpit';
      await vscode.env.openExternal(vscode.Uri.parse(gatewayUrl(this.endpoint()) + path));
      return;
    }
    if (message.type === 'copyText') {
      const id = typeof message.id === 'string' && message.id.length <= 120 ? message.id : undefined;
      try {
        if (typeof message.text !== 'string' || Buffer.byteLength(message.text) > 16_000_000) throw new Error('Invalid clipboard payload');
        await vscode.env.clipboard.writeText(message.text);
        if (id) await reply({type:'api.result', id, ok:true, status:200});
      } catch {
        if (id) await reply({type:'api.result', id, ok:false, status:400, data:{code:'clipboard',error:'Copia negli appunti non riuscita.'}});
      }
      return;
    }
    if (message.type === 'openDiff' && typeof message.text === 'string' && Buffer.byteLength(message.text) <= 2_000_000) {
      const document = await vscode.workspace.openTextDocument({ language: 'diff', content: message.text });
      if (!lifetime.aborted) await vscode.window.showTextDocument(document, { preview: true });
      return;
    }
    if(message.type==='attachSelection'){
      if (typeof message.requestId === 'string') await this.addSelection(message.requestId);
      return;
    }
    if(message.type==='notifyApproval'){
      void vscode.window.showInformationMessage(message.english===true?'YED1Z · Approval required.':'YED1Z · Serve la tua approvazione.');
      return;
    }
    if(message.type==='saveFile'){
      // The panel allows a single export and has no timeout for the native
      // save dialog. Settle it on sign-out before any new session starts.
      const cancel=()=>{void this.post({type:'savedFile',ok:false,error:'La sessione è cambiata. Verifica il file prima di riprovare.'});};
      lifetime.addEventListener('abort',cancel,{once:true});
      try{
        if(typeof message.name!=='string'||typeof message.content!=='string'||Buffer.byteLength(message.content)>16_000_000)throw new Error('File da esportare non valido o troppo grande.');
        const name=path.basename(message.name.replace(/\\/g,'/')).replace(/[\x00-\x1f\x7f]/g,'').slice(0,180);
        if(!name||name==='.'||name==='..')throw new Error('Nome del file non valido.');
        const image = typeof message.mime === 'string' && message.mime.startsWith('image/') ? message.mime : undefined;
        if (image && (binaryAttachmentMime(name) !== image || !rasterBytes(message.content, image)))
          throw new Error('Immagine non valida per questo formato.');
        const destination=await vscode.window.showSaveDialog({title:'Salva esportazione YED1Z',defaultUri:vscode.Uri.joinPath(currentEditorFolder()?.uri ?? vscode.Uri.file(homedir()),downloadFilename(name))});
        if (lifetime.aborted) return;
        if(!destination){await reply({type:'savedFile',ok:false,error:'Esportazione annullata.'});return;}
        await vscode.workspace.fs.writeFile(destination,Buffer.from(message.content,image ? 'base64' : 'utf8'));
        await reply({type:'savedFile',ok:true});
      }catch(error){await reply({type:'savedFile',ok:false,error:error instanceof Error?error.message:'Esportazione non riuscita.'});}
      finally{lifetime.removeEventListener('abort',cancel);}
      return;
    }
    if(message.type==='unsubscribe'){this.stream?.abort();this.stream=undefined;return;}
    if(message.type==='subscribe'){void this.subscribe(typeof message.after==='number'?message.after:0);return;}
    if(message.type==='cancel-api'&&typeof message.id==='string'){this.requests.get(message.id)?.abort();return;}
    if(message.type==='openAuth'&&typeof message.url==='string'){
      try{const url=new URL(message.url);if(url.protocol==='https:'&&!url.port&&!url.username&&!url.password&&['auth.openai.com','auth0.openai.com','chatgpt.com','accounts.google.com'].includes(url.hostname))await vscode.env.openExternal(vscode.Uri.parse(url.href));}catch{}return;
    }
    if((message.type!=='api' && message.type!=='downloadFile' && message.type!=='saveMedia')||typeof message.id!=='string'||message.id.length>120||this.requests.has(message.id))return;
    const id=message.id,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),gatewayTimeoutMs(message.method, message.path));this.requests.set(id,controller);
    let finishAutomatic:((response?:unknown)=>void)|undefined;
    try{
      if(this.requests.size>16)throw new Error('Troppe richieste contemporanee.');
      const endpointPath = apiPath(message.path);
      if (message.type === 'saveMedia') {
        const data = await saveMedia(await this.client(), endpointPath, controller.signal);
        controller.signal.throwIfAborted();
        await this.post({type:'api.result',id,ok:true,status:200,data});
        return;
      }
      if (message.type === 'downloadFile') {
        if (!isDeliveryDownload(endpointPath) || typeof message.name !== 'string') throw new Error('Percorso di download non valido.');
        const name = downloadFilename(message.name);
        const response = await (await this.client()).request('GET', endpointPath, undefined, controller.signal);
        if (!response.ok) {
          const error = await boundedJson(response).catch(() => ({})) as {error?: string};
          controller.signal.throwIfAborted();
          await this.post({type:'api.result',id,ok:false,status:response.status,data:{error:error?.error ?? 'Download non riuscito.'}});
          return;
        }
        const bytes = await downloadBytes(response);
        const destination = await vscode.window.showSaveDialog({title:'Salva consegna YED1Z', defaultUri:vscode.Uri.joinPath(currentEditorFolder()?.uri ?? vscode.Uri.file(homedir()),name)});
        controller.signal.throwIfAborted();
        if (destination) await vscode.workspace.fs.writeFile(destination, bytes);
        controller.signal.throwIfAborted();
        await this.post({type:'api.result',id,ok:true,status:200});
        return;
      }
      const method=typeof message.method==='string'?message.method:'GET';
      if (endpointPath.startsWith('/api/editor-workspaces/')) throw new Error('La connessione ai file appartiene all’host di VS Code.');
      if (method === 'POST' && endpointPath === '/api/logout') {
        const endpoint = this.endpoint();
        await this.configurePromise;
        if (endpoint !== this.endpoint()) throw new Error('Il gateway è cambiato durante la disconnessione.');
        await this.context.secrets.delete(keyName(endpoint));
        this.editorSessions.dispose();
        if (endpoint === this.endpoint()) this.abortAll();
        await this.post({ type: 'api.result', id, ok: true, status: 200 });
        return;
      }
      const personalPreference = method === 'PATCH' && ['/api/me/appearance', '/api/me/intelligence', '/api/me/position'].includes(endpointPath)
        || method === 'POST' && (endpointPath === '/api/me/views' || /^\/api\/me\/deliveries\/[a-zA-Z0-9_-]+\/read$/.test(endpointPath))
        || method === 'DELETE' && /^\/api\/me\/views\/view_[a-f0-9]{32}$/.test(endpointPath);
      if(method!=='GET'&&!vscode.workspace.isTrusted&&!personalPreference)throw new Error('Rendi attendibile il workspace prima di inviare attività o file al gateway.');
      let body=message.body;
      let editorSelection: Parameters<EditorSessions['remember']>[2] | undefined;
      const client = await this.client();
      const creatingServerChat = method === 'POST' && /^\/api\/workbench\/servers\/[^/]+\/conversations$/.test(endpointPath);
      const changingServerFolder = method === 'PATCH' && /^\/api\/conversations\/[a-zA-Z0-9_-]+\/workspace-scope$/.test(endpointPath);
      if ((creatingServerChat || changingServerFolder) && body && typeof body === 'object' && 'editor' in body) {
        const request = body as Record<string, unknown>;
        const expected = creatingServerChat ? request.serverPath : request.path;
        if (vscode.env.remoteName !== 'ssh-remote' || !runsOnEditorHost() || typeof expected !== 'string' ||
            currentEditorFolder()?.uri.fsPath !== expected)
          throw new Error('Verifica la cartella aperta in VS Code e riprova.');
        const folder = await observeRegisteredDirectory(expected);
        const machineIdentity = await editorMachineIdentity();
        if (folder.path !== expected || !vscode.workspace.isTrusted || currentEditorFolder()?.uri.fsPath !== expected)
          throw new Error('La cartella di VS Code è cambiata. Verifica la destinazione e riprova.');
        body = {...request,editor:{...folder,machineIdentity}};
      }
      if (method === 'POST' && endpointPath === '/api/git-profiles/identity') {
        body = await editorGitHubIdentity(body, client.endpoint, this.context.globalState, controller.signal);
        controller.signal.throwIfAborted();
        if (!body) {
          await this.post({type:'api.result',id,ok:true,status:200,data:{skipped:true}});
          return;
        }
      }
      if (method === 'POST' && endpointPath === '/api/conversations/editor') {
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Scelta cartella non valida.');
        const {desktopChoice,projectId,...conversation} = body as Record<string,unknown>;
        if (typeof projectId !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/u.test(projectId)) throw new Error('Progetto non valido.');
        const selected = await this.editorSessions.prepareDesktopConversation(client,projectId,desktopChoice);
        body = {...conversation,projectId,...selected};
      }
      if (method === 'PATCH' && /^\/api\/conversations\/[a-zA-Z0-9_-]+\/editor-folder$/.test(endpointPath)) {
        const input = body as {projectId?:string;action?:string;expectedWorkspace?:unknown} | undefined;
        if (!input?.projectId || !['choose','create','reset'].includes(input.action ?? '')) throw new Error('Selezione cartella non valida.');
        const selected = await this.editorSessions.selectChatFolder(client,input.projectId,input.action!);
        if (!selected) { await this.post({type:'api.result',id,ok:true,status:200,data:{cancelled:true}}); return; }
        body = {...selected,...(input.expectedWorkspace !== undefined && {expectedWorkspace:input.expectedWorkspace})};
      }
      if (method === 'POST' && body && typeof body === 'object' && !Array.isArray(body)) {
        const input = body as Record<string, unknown>;
        if (endpointPath === '/api/projects') {
          const {editorFolderChoice,editorDeviceRoot,editorMount:_,editorMountReuse:_reuse,...project} = input;
          if (editorDeviceRoot === true) {
            editorSelection = await this.editorSessions.prepareDesktop(client);
          }
          else if (editorFolderChoice !== undefined) {
            const selection = await this.editorSessions.prepare(client,editorFolderChoice);
            if (selection.recommendation) throw new Error('Usa il collegamento al server verificato per questa cartella.');
            editorSelection = selection;
          }
          body = {...project,...(editorSelection ? {editorMount:editorSelection.mount} : {}),...(editorSelection?.mount.deviceRoot ? {editorMountReuse:true} : {})};
        }
        if (/^\/api\/projects\/[a-zA-Z0-9_-]+\/workspace\/preview$/.test(endpointPath) && input.editorFolderChoice !== undefined) {
          const selection = await this.editorSessions.prepare(client, input.editorFolderChoice);
          if (!selection.recommendation) throw new Error('Il server della cartella deve essere verificato di nuovo.');
          const {binding,editor} = selection.recommendation;
          body = { serverId: binding.serverId, path: editor.path, editor };
        }
        if (endpointPath === '/api/workbench/editor') body = { ...input, editor: await editorFolder(false).catch(() => undefined) ?? null };
        const chat=/^\/api\/conversations\/([a-zA-Z0-9_-]+)\/(?:messages|rewrite)$/.exec(endpointPath);
        const resume=/^\/api\/runs\/[a-zA-Z0-9_-]+\/resume$/.test(endpointPath);
        if ((chat || resume) && ('editorScope' in input || 'editorAutomatic' in input || 'automaticTurn' in input)) {
          const {editorProjectId,editorRootHint,editorAutomatic,automaticTurn:_turn,editorScope:_scope,...message} = input;
          if (editorRootHint !== undefined && (typeof editorRootHint !== 'string' || editorRootHint !== currentEditorFolder()?.uri.fsPath))
            throw new Error('La cartella aperta in VS Code è cambiata. Controlla la destinazione prima di inviare di nuovo.');
          if (editorAutomatic!==undefined) {
            if (!('editorScope' in input) || typeof editorProjectId!=='string' || !/^[a-zA-Z0-9_-]{1,200}$/u.test(editorProjectId) ||
                (message.permissions as {commands?:unknown}|undefined)?.commands!==true)
              throw new Error('I comandi automatici richiedono un progetto collegato e l’autorizzazione per questo turno.');
            const conversationId=chat?.[1] ?? message.editorConversationId;
            if(typeof conversationId!=='string' || !/^[a-zA-Z0-9_-]{1,200}$/u.test(conversationId))
              throw new Error('Riapri la conversazione da riprendere.');
            const automatic=await this.editorSessions.prepareAutomatic(client,editorProjectId,conversationId,editorAutomatic);
            finishAutomatic=automatic.finish;
            body={...message,editorScope:automatic.proof};
          } else if ('editorScope' in input) {
            const execution = typeof editorProjectId === 'string'
              ? await this.editorSessions.connect(client,editorProjectId)
              : await editorFolder(false).catch(() => undefined) ?? null;
            body = {...message,editorScope:execution};
          } else body=message;
        }
      }
      if((method==='POST'&&['/api/accounts','/api/connections'].includes(endpointPath) || method==='PATCH'&&/^\/api\/accounts\/[a-zA-Z0-9_-]+$/.test(endpointPath))&&body&&typeof body==='object'&&!Array.isArray(body)){
        const account={...body as Record<string,unknown>};
        if(account.requestSecret===true){const secret=await vscode.window.showInputBox({title:'YED1Z · Chiave del provider',prompt:'La chiave viene inviata al gateway e non entra nel webview.',password:true,ignoreFocusOut:true});if(!secret)throw new Error('Inserimento della chiave annullato.');account.secret=secret;}
        delete account.requestSecret;body=account;
      }
      if ((method === 'POST' && endpointPath === '/api/git-profiles' || method === 'PATCH' && /^\/api\/git-profiles\/[a-zA-Z0-9_-]+$/.test(endpointPath)) && body && typeof body === 'object' && !Array.isArray(body)) {
        const profile = { ...body as Record<string, unknown> };
        if (profile.requestSecret === true) {
          const token = await vscode.window.showInputBox({ title: 'YED1Z · Token Git', prompt: 'La credenziale viene inviata al gateway configurato e non entra nel webview.', password: true, ignoreFocusOut: true, validateInput: value => value.length > 16000 ? 'Token troppo lungo.' : !value.trim() ? 'Inserisci il token o annulla.' : null });
          if (!token?.trim()) throw new Error('Inserimento del token Git annullato.');
          profile.token = token;
        } else if (typeof profile.token === 'string' && profile.token !== '') {
          throw new Error('Inserisci il token Git nel campo protetto di VS Code.');
        }
        delete profile.requestSecret; body = profile;
      }
      if (method === 'POST' && /^\/api\/accounts\/[a-zA-Z0-9_-]+\/login\/respond$/.test(endpointPath) && body && typeof body === 'object' && !Array.isArray(body)) {
        const response = { ...body as Record<string, unknown> };
        if (response.requestCode === true) {
          const code = await vscode.window.showInputBox({ title: 'YED1Z · Risposta di autorizzazione', prompt: 'Incolla il codice o URL restituito dal provider dopo il login.', password: true, ignoreFocusOut: true, validateInput: value => value.trim().length > 4096 ? 'Risposta troppo lunga.' : null });
          if (!code?.trim()) throw new Error('Inserimento del codice annullato.');
          response.code = code.trim();
        }
        delete response.requestCode;
        body = response;
      }
      const response=await client.request(method,endpointPath,body,controller.signal).catch(error => {
        if (controller.signal.aborted || endpointPath.split('?')[0] !== '/api/bootstrap') throw error;
        throw new Error(connectionProblem(client.endpoint));
      });
      let data:unknown;
      try {
        data=await boundedJson(response);
        if(!response.body)throw new Error('Risposta senza contenuto.');
      } catch {
        controller.signal.throwIfAborted();
        if(response.status===401)this.terminals.dispose();
        await this.post({type:'api.result',id,ok:false,status:response.status,data:{
          error:response.ok ? 'Risposta del gateway incompleta. Controlla lo stato prima di ripetere l’operazione.'
            : `Il gateway ha risposto HTTP ${response.status}.`,code:'invalid_response'}});
        return;
      }
      controller.signal.throwIfAborted();
      finishAutomatic?.(response.ok ? data : undefined);
      finishAutomatic=undefined;
      if (method === 'GET' && endpointPath.split('?')[0] === '/api/bootstrap' && response.ok && !controller.signal.aborted) {
        const bootstrap = data as Bootstrap;
        this.terminals.reconcile(client.endpoint,bootstrap.user,bootstrap);
        if (bootstrap.user && Array.isArray(bootstrap.projects)) this.editorSessions.reconnectDesktop(client,bootstrap.projects,bootstrap.user.id);
        if (Array.isArray(bootstrap.runs)) for(const run of bootstrap.runs)this.editorSessions.observeRun(run.projectId,run.id,run.status);
      }
      if (response.status === 401) this.terminals.dispose();
      if (editorSelection) {
        if (response.ok) await this.editorSessions.remember(client,data as Project,editorSelection,response.status === 201,response.headers.get('X-Yed1z-Editor-Key-Digest'));
        else if (response.status < 500) await this.editorSessions.discardDesktop(client,editorSelection.mount);
      }
      controller.signal.throwIfAborted();
      await this.post({type:'api.result',id,ok:response.ok,status:response.status,data});
    }catch(error){
      // The next webview starts its request sequence at ui-1 again.
      if(this.requests.get(id)!==controller)return;
      const status = controller.signal.aborted ? 499 : error instanceof GatewayNotConfigured ? 401 : 502;
      await this.post({type:'api.result',id,ok:false,status,data:{error:controller.signal.aborted?'Richiesta interrotta.':error instanceof Error?error.message:'Gateway non raggiungibile.',code:'host_error'}});
    }
    finally{finishAutomatic?.();clearTimeout(timer);if(this.requests.get(id)===controller)this.requests.delete(id);}
  }
  private async subscribe(after:number):Promise<void>{
    this.stream?.abort();const controller=new AbortController();this.stream=controller;
    let cursor=Number.isSafeInteger(after)&&after>=0?after:0;
    while(!controller.signal.aborted&&this.view){
      // The coordinator sends a heartbeat every 15 s. Bound both the initial
      // handshake and a silent TCP connection, then resume at the last full frame.
      const idle=new AbortController();
      const signal=AbortSignal.any([controller.signal,idle.signal]);
      const watchdog=setTimeout(()=>idle.abort(),50_000);
      try{
        const response=await(await this.client()).request('GET',`/api/events?after=${cursor}`,undefined,signal);
        if(!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')){
          await response.body?.cancel().catch(()=>{});
          throw new Error(`Streaming HTTP ${response.status}.`);
        }
        signal.throwIfAborted();
        await this.post({type:'connection',connected:true});
        await consumeEvents(response,event=>{
          if(typeof event.type!=='string' || typeof event.id!=='number' || !Number.isSafeInteger(event.id) ||
              event.id!==0 && event.id<=cursor)return;
          if(event.id>0)cursor=event.id;
          if(event.type==='run.updated')this.editorSessions.observeRun(event.projectId,event.runId,(event.data as {status?:unknown}|undefined)?.status);
          void this.post({type:'event',event});
        },signal,()=>watchdog.refresh());
        if(!controller.signal.aborted)await this.post({type:'connection',connected:false});
      }catch(error){if(!controller.signal.aborted)await this.post({type:'connection',connected:false,message:error instanceof Error?error.message:'Connessione interrotta.'});}
      finally{clearTimeout(watchdog);}
      if(controller.signal.aborted)break;
      await new Promise<void>(resolve=>{const timer=setTimeout(done,2500);function done(){controller.signal.removeEventListener('abort',abort);resolve();}function abort(){clearTimeout(timer);done();}controller.signal.addEventListener('abort',abort,{once:true});});
    }
  }
  async configure(mode: 'portal' | 'custom' = 'portal') {
    if (this.configurePromise) return this.configurePromise;
    this.configurePromise = this.doConfigure(mode);
    try { await this.configurePromise; }
    catch (error) {
      void vscode.window.showErrorMessage(error instanceof Error ? error.message : 'Collegamento a YED1Z non riuscito.');
    } finally { this.configurePromise = undefined; }
  }

  private async customEndpoint(saved: string[]) {
    if (saved.length) {
      const choices = saved.map(endpoint => ({ label: endpoint, description: endpoint === this.endpoint() ? 'Gateway in uso' : 'Gateway salvato', endpoint }));
      const pick = await vscode.window.showQuickPick([...choices, { label:'Aggiungi un gateway', description:'', endpoint:'' }], { title:'YED1Z · Gateway dell’editor' });
      if (!pick) return;
      if (pick.endpoint) return gatewayUrl(pick.endpoint);
    }
    const value = await vscode.window.showInputBox({
      title:'YED1Z · Collega Control Room', value:this.endpoint(), ignoreFocusOut:true,
      prompt:'Indirizzo del gateway personalizzato. In Remote SSH, localhost indica la macchina remota.',
      validateInput:value => { try { gatewayUrl(value); return null; } catch (error) { return (error as Error).message; } },
    });
    return value ? gatewayUrl(value) : undefined;
  }

  private async doConfigure(mode: 'portal' | 'custom') {
    const saved = this.context.globalState.get<string[]>('yed1z.endpoints', []);
    const endpoint = mode === 'portal' ? portal : await this.customEndpoint(saved);
    if (!endpoint) return;
    const key = keyName(endpoint);
    const previous = await this.context.secrets.get(key);
    // Never use a key from the previous host when switching to the shared portal.
    const verify = async (token: string) => {
      const client = new GatewayClient(endpoint,token);
      return client.verifyKey().catch(error => {
        if (error instanceof TypeError || (error instanceof Error && error.name === 'TimeoutError')) throw new Error(connectionProblem(endpoint));
        throw error;
      });
    };
    let token = previous;
    if (mode === 'custom' || !token || !await verify(token)) {
      const keep = mode === 'custom' ? previous : undefined;
      const entered = await vscode.window.showInputBox({
        title:'YED1Z · Chiave personale', password:true, ignoreFocusOut:true,
        prompt:keep ? endpoint + ' · Lascia vuoto per conservare la chiave salvata.'
          : endpoint + ' · Inserisci la chiave personale che usi sul portale. VS Code la ricorderà.',
        validateInput:value => value.trim() || keep ? null : 'Inserisci la chiave personale.',
      });
      if (entered === undefined) return;
      token = entered.trim() || keep;
      if (!token) return;
      if (!await verify(token)) throw new Error('Chiave non valida per ' + endpoint + '. Verifica la chiave personale e riprova.');
    }
    if (token !== previous) await this.context.secrets.store(key,token);
    await this.context.globalState.update('yed1z.endpoint',endpoint);
    this.editorSessions.dispose();
    this.abortAll();
    await this.context.globalState.update('yed1z.endpoints',[endpoint,...saved.filter(item => item !== endpoint)].slice(0,25));
    await this.postHost();
    await this.post({type:'configured'});
    if (!this.view) await vscode.commands.executeCommand('haloforge.chat.focus');
  }
  async uploadFile(uri?: vscode.Uri) {
    try {
      await openUploadPanel(uri, () => this.client());
    } catch (error) {
      void vscode.window.showErrorMessage(error instanceof Error ? error.message : 'Caricamento non disponibile.');
    }
  }
  async addSelection(requestId?: string){
    const lifetime=this.panelLifetime.signal;
    const missing = async () => {
      if (requestId !== undefined) await this.post({type:'selection',requestId,name:'',content:''});
    };
    if(!vscode.workspace.isTrusted){void vscode.window.showErrorMessage('Rendi attendibile il workspace prima di trasferire una selezione.');return missing();}
    const editor=vscode.window.activeTextEditor;if(!editor||editor.selection.isEmpty)return missing();
    const content=editor.document.getText(editor.selection);if(Buffer.byteLength(content)>1_000_000){void vscode.window.showErrorMessage('La selezione supera 1 MB.');return missing();}
    await vscode.commands.executeCommand('haloforge.chat.focus');
    if (lifetime.aborted) return;
    if (!vscode.workspace.isTrusted) return missing();
    await this.post({type:'selection',name:vscode.workspace.asRelativePath(editor.document.uri),content,
      ...(requestId !== undefined && {requestId})});
  }
  async openPortal(){await vscode.env.openExternal(vscode.Uri.parse(gatewayUrl(this.endpoint()) + '/control'));}
  dispose(){this.hostSubscription.dispose();this.chatFiles.dispose();this.editorSessions.dispose();this.abortAll();}
}
export function activate(context:vscode.ExtensionContext){
  const view=new CommandView(context);context.subscriptions.push(view,vscode.window.registerWebviewViewProvider('haloforge.chat',view,{webviewOptions:{retainContextWhenHidden:true}}),
    vscode.commands.registerCommand('haloforge.open',()=>vscode.commands.executeCommand('haloforge.chat.focus')),
    vscode.commands.registerCommand('yed1z.uploadFile',uri=>view.uploadFile(uri)),
    vscode.commands.registerCommand('yed1z.configure',()=>view.configure()),
    vscode.commands.registerCommand('yed1z.customGateway',()=>view.configure('custom')),
    vscode.commands.registerCommand('haloforge.addSelection',()=>view.addSelection()),vscode.commands.registerCommand('yed1z.openPortal',()=>view.openPortal()));
  registerUpdates(vscode,context);
}
export function deactivate(){}
