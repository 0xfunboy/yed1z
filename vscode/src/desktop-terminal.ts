import { randomUUID } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { hostname } from 'node:os';
import path from 'node:path';
import * as vscode from 'vscode';
import type { Bootstrap, RunEvent } from '../../src/contracts.ts';
import { workbenchProtectedPath } from '../../src/execution/workbench-fs.ts';
import { validFolderName } from '../../src/shared/folder-name.ts';
import type { WorkbenchTerminalSession, WorkbenchTerminalSnapshot } from '../../src/workbench-types.ts';
import type { GatewayClient } from './client.ts';
import type { EditorSessions } from './editor-session.ts';

// The PTY is owned by this editor host. It never uses the agent job channel or a gateway terminal.
interface Pty {
    write(data: string): void;
    resize(cols: number, rows: number): void;
    kill(): void;
    onData(fn: (data: string) => void): vscode.Disposable;
    onExit(fn: (event: { exitCode: number; signal?: number }) => void): vscode.Disposable;
}
interface PtyModule {
    spawn(shell: string, args: string[], options: { name: string; cwd: string; cols: number; rows: number; env: NodeJS.ProcessEnv }): Pty;
}
interface Target {
    userId: string; path: string; choiceId?: string; conversationId?: string;
}
interface Session {
    standby: boolean;
    endpoint: string;
    target: Target;
    session: WorkbenchTerminalSession;
    process: Pty;
    listeners: vscode.Disposable[];
    buffer: string;
    pending: string;
    seq: number;
    checkedAt: number;
    timer?: NodeJS.Timeout;
    warning?: NodeJS.Timeout;
    idleExpired?: boolean;
    flush?: NodeJS.Timeout;
}
const MAX_RUNNING = 4;
const MAX_BUFFER = 256 * 1024;
const IDLE_TIMEOUT = 30 * 60 * 1000;
const CLOSED_RETENTION = 5 * 60 * 1000;

function terminalModule(): PtyModule {
    const root = vscode.env.appRoot;
    if (root && path.isAbsolute(root)) {
        const load = createRequire(path.join(root,'package.json'));
        // Only load the native module shipped for the running Electron/Node ABI. Never resolve from the project.
        for (const dir of ['node_modules','node_modules.asar','node_modules.asar.unpacked']) {
            try {
                const addon = load(path.join(root,dir,'node-pty')) as PtyModule;
                if (typeof addon.spawn === 'function') return addon;
            } catch { /* VS Code packages differ across platforms. */ }
        }
    }
    throw new Error('Il terminale integrato non è disponibile in questa installazione di VS Code. Apri il terminale nativo.');
}

/** Pass only the environment needed by an interactive shell. Windows environment names are case insensitive. */
export function desktopShell(platform: NodeJS.Platform, detected: string, source: NodeJS.ProcessEnv) {
    const windows = platform === 'win32';
    const keys = new Map(Object.keys(source).map(key => [windows ? key.toUpperCase() : key,key]));
    const env: NodeJS.ProcessEnv = { TERM:'xterm-256color', COLORTERM:'truecolor' };
    for (const key of ['PATH','HOME','USER','LOGNAME','SHELL','LANG','LC_ALL','LC_CTYPE','TMPDIR',
        'SystemRoot','windir','ComSpec','PATHEXT','TEMP','TMP','APPDATA','LOCALAPPDATA','ProgramData','ALLUSERSPROFILE',
        'ProgramFiles','ProgramFiles(x86)','ProgramW6432','USERPROFILE','USERNAME','HOMEDRIVE','HOMEPATH','PSModulePath']) {
        const actual = keys.get(windows ? key.toUpperCase() : key);
        if (actual && source[actual] !== undefined) env[key] = source[actual];
    }
    // Never ask the working directory to resolve a relative profile executable.
    const host = windows ? path.win32 : path.posix;
    const fallback = windows ? env.ComSpec : env.SHELL || '/bin/sh';
    const shell = host.isAbsolute(detected || '') ? detected : fallback;
    if (!shell || !host.isAbsolute(shell)) throw new Error('Configura una shell predefinita in VS Code.');
    return {shell,env};
}

function launch(cwd: string, cols: number, rows: number): Pty {
    const {shell,env} = desktopShell(process.platform,vscode.env.shell,process.env);
    return terminalModule().spawn(shell,[],{name:'xterm-256color',cwd,cols,rows,env});
}

async function childDirectory(root: string, relative: unknown): Promise<string> {
    if (relative === undefined || relative === '.') return root;
    if (typeof relative !== 'string' || relative.length > 4096 || !relative.split('/').every(validFolderName) ||
        workbenchProtectedPath(relative)) throw new Error('Scegli una sottocartella del percorso attivo.');
    const cwd = path.join(root,relative);
    if (await realpath(cwd) !== cwd || !(await lstat(cwd)).isDirectory()) throw new Error('La sottocartella è cambiata.');
    return cwd;
}

function readTarget(value: unknown): Target {
    const {userId,path,choiceId,conversationId} = (value ?? {}) as Record<string,unknown>;
    const id = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,200}$/u.test(v);
    if (typeof userId === 'string' && userId && typeof path === 'string' && path && path.length <= 4096) {
        if (id(choiceId) && conversationId === undefined) return {userId,path,choiceId};
        if (id(conversationId) && choiceId === undefined) return {userId,path,conversationId};
    }
    throw new Error('Scegli una cartella su Questo PC.');
}

function size(value: unknown, min: number, max: number, fallback: number): number {
    if (value === undefined) return fallback;
    if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new Error('Dimensione terminale non valida.');
    return Math.max(min, Math.min(max,value));
}

export class DesktopTerminals {
    private readonly sessions = new Map<string,Session>();
    private generation = 0;
    private readonly editor: Pick<EditorSessions,'authorizeDesktopTarget'|'desktopTargetCurrent'>;
    private readonly emit: (event: RunEvent) => void;

    constructor(editor: DesktopTerminals['editor'], emit: (event: RunEvent) => void) {
        this.editor = editor;
        this.emit = emit;
    }

    reconcile(endpoint: string, user: {id: string; role?: string}, bootstrap?: Bootstrap): void {
        if (!user || !['admin','operator'].includes(user.role ?? '') ||
            [...this.sessions.values()].some(item => item.endpoint !== endpoint || item.target.userId !== user.id)) {
            this.dispose();
            return;
        }
        for (const item of this.sessions.values()) {
            if (!this.current(item)) { this.drop(item); continue; }
            const id = item.target.conversationId;
            if (!id || !bootstrap) continue;
            const chat = bootstrap.conversations?.find(entry => entry.id === id);
            if (!chat) {
                // A paged bootstrap omits older conversations that still belong to this account.
                if (bootstrap.chatArchive?.ids && !bootstrap.chatArchive.ids.includes(id)) this.drop(item);
                continue;
            }
            const project = bootstrap.projects?.find(entry => entry.id === chat.projectId);
            if (chat.ownerId !== user.id || chat.serverId || chat.serverScope || project?.ownerId !== user.id ||
                project.serverId || project.targetId || !project.editorFolder?.deviceRoot ||
                (chat.editorChatFolder?.path ?? project.editorFolder.path) !== item.target.path) this.drop(item);
        }
    }

    private current(item: Session) {
        return this.sessions.get(item.session.id) === item &&
            this.editor.desktopTargetCurrent(item.endpoint,item.target.userId,item.target.choiceId);
    }

    private drop(item: Session): void {
        this.sessions.delete(item.session.id);
        clearTimeout(item.timer);
        clearTimeout(item.warning);
        clearTimeout(item.flush);
        for (const listener of item.listeners) listener.dispose();
        if (item.session.status === 'running') {
            try { item.process.kill(); } catch { /* Already exited. */ }
        }
    }

    private flush(item: Session) {
        clearTimeout(item.flush);
        item.flush = undefined;
        if (!item.pending) return;
        const chunk = item.pending;
        item.pending = '';
        item.buffer = (item.buffer + chunk).slice(-MAX_BUFFER);
        item.session.updatedAt = new Date().toISOString();
        this.emit({id:0,ownerId:item.target.userId,type:'terminal.output',createdAt:item.session.updatedAt,
            data:{sessionId:item.session.id, seq:++item.seq,chunk}});
    }

    private idle(item: Session) {
        clearTimeout(item.timer);
        clearTimeout(item.warning);
        item.warning = setTimeout(() => {
            if (!this.current(item)) { this.drop(item); return; }
            this.emit({id:0,ownerId:item.target.userId,type:'terminal.idle',createdAt:new Date().toISOString(),
                data:{sessionId:item.session.id}});
        },IDLE_TIMEOUT-120_000).unref();
        item.timer = setTimeout(() => {
            item.idleExpired=true;
            try { item.process.kill(); } catch { this.drop(item); }
        },IDLE_TIMEOUT).unref();
    }

    private open(endpoint: string, target: Target, cwd: string, cols: number, rows: number, standby: boolean) {
        const records = [...this.sessions.values()];
        if (records.filter(item => item.session.status === 'running').length >= MAX_RUNNING) {
            const idle = records.find(item => item.standby && item.endpoint===endpoint &&
                item.target.userId===target.userId && item.session.status==='running');
            if (!idle) throw new Error('Puoi aprire fino a quattro terminali su Questo PC. Chiudine uno per continuare.');
            this.drop(idle);
        }
        const closed = records.filter(item => item.session.status === 'closed');
        if (closed.length >= MAX_RUNNING) this.drop(closed[0]);
        const pty = launch(cwd,cols,rows);
        const now = new Date().toISOString();
        const session: WorkbenchTerminalSession = {id:'desktop-'+randomUUID(), serverId:'desktop', serverLabel:hostname(),
            kind:'local',cwd,cols,rows,status:'running',createdAt:now,updatedAt:now};
        const item: Session = {standby,session,endpoint,target,process:pty,checkedAt:Date.now(),buffer:'',pending:'',seq:0,listeners:[]};
        this.sessions.set(session.id,item);
        this.idle(item);
        item.listeners.push(pty.onData(data => {
            if (!this.current(item)) { this.drop(item); return; }
            // A long-running program can be active without a single keystroke.
            if (item.session.status!=='running') return;
            this.idle(item);
            item.pending += data;
            if (item.pending.length >= 8192) this.flush(item);
            else item.flush ??= setTimeout(() => {
                if (this.current(item)) this.flush(item);
                else this.drop(item);
            },16);
        }),pty.onExit(({exitCode,signal}) => {
            clearTimeout(item.timer);
            clearTimeout(item.warning);
            session.status='closed';
            if (!this.current(item)) { this.drop(item); return; }
            this.flush(item);
            session.updatedAt = new Date().toISOString();
            session.exitCode = exitCode;
            session.signal = signal ? String(signal) : null;
            if(item.idleExpired) session.closeReason='idle';
            this.emit({id:0,ownerId:target.userId,type:'terminal.closed',createdAt:session.updatedAt,
                data:{sessionId:session.id, exitCode, signal:session.signal, ...(session.closeReason && {closeReason:session.closeReason})}});
            item.timer = setTimeout(() => this.drop(item),CLOSED_RETENTION).unref();
        }));
        return {...session};
    }

    async request(client: GatewayClient, value: unknown, action: unknown, message: Record<string,unknown>) {
        const target = readTarget(value);
        const {endpoint} = client, generation = this.generation;
        const matches = (item: Session) => item.endpoint === endpoint && item.target.userId === target.userId &&
            item.target.choiceId === target.choiceId && item.target.conversationId === target.conversationId &&
            item.target.path === target.path;
        const check = () => {
            if (this.generation !== generation || !this.editor.desktopTargetCurrent(endpoint,target.userId,target.choiceId))
                throw new Error('La sessione o la cartella di Questo PC è cambiata.');
        };
        for (const item of this.sessions.values()) if (!this.current(item)) this.drop(item);
        check();
        const authorize = async () => {
            try {
                const directory = await this.editor.authorizeDesktopTarget(client,target);
                check();
                if (directory !== target.path) throw new Error('La cartella del terminale è cambiata.');
                return directory;
            } catch (error) {
                if (generation === this.generation) for (const item of this.sessions.values()) if (matches(item)) this.drop(item);
                throw error;
            }
        };
        if (action === 'list') {
            await authorize();
            return {sessions:[...this.sessions.values()].filter(matches).map(item => ({...item.session}))};
        }
        if (action === 'open') {
            const cwd = await childDirectory(await authorize(),message.relativePath);
            check();
            if (message.reuse === true) {
                const running = [...this.sessions.values()].findLast(item => matches(item) &&
                    item.session.status === 'running' && item.session.cwd === cwd);
                if (running) return {...running.session};
            }
            return this.open(endpoint,target,cwd,size(message.cols,10,400,100),size(message.rows,4,200,30),message.reuse===true);
        }
        const item = typeof message.sessionId === 'string' && this.sessions.get(message.sessionId);
        if (!item || !matches(item)) throw new Error('Sessione terminale non disponibile per questa cartella.');
        if (action === 'close') { this.drop(item); return; }
        // A bootstrap or sign-out revokes sessions immediately. Refresh the grant without a round trip per key.
        if (action === 'snapshot' || Date.now() - item.checkedAt > 5000) {
            await authorize();
            if (!this.current(item)) throw new Error('La sessione terminale è chiusa.');
            item.checkedAt=Date.now();
        }
        if (action === 'snapshot') {
            this.flush(item);
            return {...item.session,buffer:item.buffer,seq:item.seq} satisfies WorkbenchTerminalSnapshot;
        }
        if (item.session.status !== 'running') throw new Error('La sessione terminale è chiusa.');
        if (action === 'input') {
            if (typeof message.data !== 'string' || !message.data || Buffer.byteLength(message.data)>16384)
                throw new Error('Input terminale non valido o troppo grande.');
            item.standby=false;
            item.process.write(message.data);
            this.idle(item);
            return;
        }
        if (action === 'resize') {
            const cols = size(message.cols,10,400,item.session.cols), rows = size(message.rows,4,200,item.session.rows);
            item.standby=false;
            item.process.resize(cols,rows);
            Object.assign(item.session,{cols,rows,updatedAt:new Date().toISOString()});
            this.idle(item);
            return {...item.session};
        }
        throw new Error('Azione terminale non valida.');
    }

    dispose(): void {
        this.generation++;
        for (const session of this.sessions.values()) this.drop(session);
    }
}
