import { spawn, type ChildProcess } from 'node:child_process';
import type { Writable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import type { User } from './contracts.ts';
import { cleanEnvironment } from './execution/process.ts';
import { quoteRemote } from './execution/remote.ts';
import type { Store } from './store.ts';
import { AppError, assert, id, now, object, str } from './util.ts';
import type { WorkbenchServers } from './workbench-servers.ts';
import type { WorkbenchTerminalSession, WorkbenchTerminalSnapshot } from './workbench-types.ts';

const MAX_SESSIONS_PER_USER = 4;
const MAX_GLOBAL_SESSIONS = 12;
const MAX_BUFFER_CHARS = 256 * 1024;
const MAX_INPUT_BYTES = 16 * 1024;
const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const FLUSH_INTERVAL_MS = 16;
const FLUSH_THRESHOLD_CHARS = 8192;
const CLOSED_RETENTION_MS = 5 * 60 * 1000;

const PTY_HELPER = `
import fcntl, json, os, pty, select, selectors, signal, struct, sys, termios

cols = max(10, min(400, int(sys.argv[1])))
rows = max(4, min(200, int(sys.argv[2])))
mode = sys.argv[3]
cwd = sys.argv[4]

master, slave = pty.openpty()
fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))

pid = os.fork()
if pid == 0:
    os.close(master)
    os.setsid()
    fcntl.ioctl(slave, termios.TIOCSCTTY, 0)
    os.dup2(slave, 0)
    os.dup2(slave, 1)
    os.dup2(slave, 2)
    if slave > 2:
        os.close(slave)
    try:
        os.close(3)
    except OSError:
        pass
    env = dict(os.environ)
    env["TERM"] = "xterm-256color"
    env["COLORTERM"] = "truecolor"
    if mode == "local":
        os.chdir(cwd)
        shell = "/bin/bash" if os.access("/bin/bash", os.X_OK) else env.get("SHELL", "/bin/sh")
        flag = "-il" if os.path.basename(shell) == "bash" else "-i"
        os.execvpe(shell, [shell, flag], env)
    else:
        os.execvpe(sys.argv[5], sys.argv[5:], env)
    os._exit(127)

os.close(slave)
for fd in (master, 0, 3):
    os.set_blocking(fd, False)

sel = selectors.DefaultSelector()
sel.register(master, selectors.EVENT_READ, "pty")
sel.register(0, selectors.EVENT_READ, "stdin")
sel.register(3, selectors.EVENT_READ, "ctrl")
ctrl_buf = b""
pty_open = True

def write_stdout(data):
    view = memoryview(data)
    while len(view):
        try:
            n = os.write(1, view)
            view = view[n:]
        except BlockingIOError:
            select.select([], [1], [], 0.2)

def write_pty(data):
    view = memoryview(data)
    while len(view):
        try:
            n = os.write(master, view)
            view = view[n:]
        except BlockingIOError:
            select.select([], [master], [], 0.2)

while pty_open:
    for key, _ in sel.select(timeout=0.5):
        tag = key.data
        if tag == "pty":
            try:
                chunk = os.read(master, 8192)
            except OSError:
                chunk = b""
            if not chunk:
                pty_open = False
                break
            write_stdout(chunk)
        elif tag == "stdin":
            try:
                chunk = os.read(0, 8192)
            except OSError:
                chunk = b""
            if not chunk:
                sel.unregister(0)
            else:
                try:
                    write_pty(chunk)
                except OSError:
                    pty_open = False
                    break
        elif tag == "ctrl":
            try:
                chunk = os.read(3, 4096)
            except OSError:
                chunk = b""
            if not chunk:
                sel.unregister(3)
            else:
                ctrl_buf += chunk
                while b"\\n" in ctrl_buf:
                    line, ctrl_buf = ctrl_buf.split(b"\\n", 1)
                    try:
                        msg = json.loads(line.decode("utf-8"))
                        c = max(10, min(400, int(msg["cols"])))
                        r = max(4, min(200, int(msg["rows"])))
                        fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack("HHHH", r, c, 0, 0))
                        try:
                            os.killpg(pid, signal.SIGWINCH)
                        except OSError:
                            pass
                    except Exception:
                        pass
    try:
        wpid, status = os.waitpid(pid, os.WNOHANG)
        if wpid == pid:
            while True:
                try:
                    rem = os.read(master, 8192)
                except OSError:
                    rem = b""
                if not rem:
                    break
                write_stdout(rem)
            pty_open = False
            code = os.waitstatus_to_exitcode(status)
            sys.exit(0 if code == 0 else (128 + (-code) if code < 0 else code))
    except ChildProcessError:
        break

try:
    _, status = os.waitpid(pid, 0)
    code = os.waitstatus_to_exitcode(status)
    sys.exit(0 if code == 0 else (128 + (-code) if code < 0 else code))
except ChildProcessError:
    sys.exit(0)
`;

interface LiveTerminal {
    standby: boolean;
    session: WorkbenchTerminalSession;
    ownerId: string;
    child: ChildProcess;
    ctrl?: Writable;
    decoder: StringDecoder;
    buffer: string;
    pending: string;
    seq: number;
    flushTimer?: ReturnType<typeof setTimeout>;
    idleTimer?: ReturnType<typeof setTimeout>;
    warningTimer?: ReturnType<typeof setTimeout>;
    closedAtMs?: number;
    closing?: Promise<void>;
}

function clampCols(value: unknown, fallback = 100): number {
    if (value === undefined) return fallback;
    assert(typeof value === 'number' && Number.isSafeInteger(value), 400, 'TERMINAL_SIZE', 'Dimensione colonne non valida.');
    return Math.max(10, Math.min(400, value));
}

function clampRows(value: unknown, fallback = 30): number {
    if (value === undefined) return fallback;
    assert(typeof value === 'number' && Number.isSafeInteger(value), 400, 'TERMINAL_SIZE', 'Dimensione righe non valida.');
    return Math.max(4, Math.min(200, value));
}

/** Interactive server PTY manager. Sessions are owner-scoped, bounded and ephemeral. */
export class WorkbenchTerminals {
    private readonly store: Store;
    private readonly workbench: WorkbenchServers;
    private readonly sessions = new Map<string, LiveTerminal>();
    private closingAll = false;

    constructor(store: Store, workbench: WorkbenchServers) {
        this.store = store;
        this.workbench = workbench;
    }

    private pruneClosed(): void {
        const cutoff = Date.now() - CLOSED_RETENTION_MS;
        for (const [key, item] of this.sessions) {
            if (item.session.status === 'closed' && (item.closedAtMs ?? 0) < cutoff) this.sessions.delete(key);
        }
    }

    private runningCount(ownerId?: string): number {
        let count = 0;
        for (const item of this.sessions.values()) {
            if (item.session.status === 'running' && (!ownerId || item.ownerId === ownerId)) count++;
        }
        return count;
    }

    private requireOwned(user: User, sessionId: string): LiveTerminal {
        this.pruneClosed();
        const actor = this.store.require<User>('user', user.id);
        assert(['admin', 'operator'].includes(actor.role), 403, 'OPERATOR_REQUIRED', 'Terminale riservato agli operatori.');
        const item = this.sessions.get(sessionId);
        assert(item && item.ownerId === actor.id, 404, 'TERMINAL_NOT_FOUND', 'Sessione terminale non trovata.');
        return item;
    }

    private touchIdle(item: LiveTerminal): void {
        if (item.idleTimer) clearTimeout(item.idleTimer);
        clearTimeout(item.warningTimer);
        if (item.session.status !== 'running' || item.closing) return;
        item.warningTimer=setTimeout(()=>{
            this.store.events.emit('event',{id:0,ownerId:item.ownerId,type:'terminal.idle',
                data:{sessionId:item.session.id},createdAt:now()});
        },IDLE_TIMEOUT_MS-120_000).unref();
        item.idleTimer = setTimeout(() => { item.session.closeReason='idle'; void this.terminate(item); }, IDLE_TIMEOUT_MS);
        item.idleTimer.unref();
    }

    private flushOutput(item: LiveTerminal): void {
        if (item.flushTimer) { clearTimeout(item.flushTimer); item.flushTimer = undefined; }
        if (!item.pending) return;
        const chunk = item.pending;
        item.pending = '';
        item.buffer = (item.buffer + chunk).slice(-MAX_BUFFER_CHARS);
        item.seq += 1;
        item.session.updatedAt = now();
        this.store.events.emit('event', {
            id: 0,
            ownerId: item.ownerId,
            type: 'terminal.output',
            data: { sessionId: item.session.id, seq: item.seq, chunk },
            createdAt: item.session.updatedAt,
        });
    }

    private enqueueOutput(item: LiveTerminal, chunk: string): void {
        if (!chunk) return;
        item.pending += chunk;
        if (item.pending.length >= FLUSH_THRESHOLD_CHARS) {
            this.flushOutput(item);
        } else if (!item.flushTimer) {
            item.flushTimer = setTimeout(() => this.flushOutput(item), FLUSH_INTERVAL_MS);
            item.flushTimer.unref();
        }
    }

    private terminate(item: LiveTerminal): Promise<void> {
        clearTimeout(item.warningTimer);
        if (item.closing) return item.closing;
        if (item.session.status === 'closed') return Promise.resolve();
        item.closing = new Promise<void>(resolve => {
            const pid = item.child.pid;
            let done = false;
            const finish = () => { if (!done) { done = true; resolve(); } };
            item.child.once('close', finish);
            try { item.ctrl?.end(); } catch { /* Ignore closed pipe. */ }
            try { item.child.stdin?.end(); } catch { /* Ignore closed pipe. */ }
            if (pid && process.platform !== 'win32') {
                try { process.kill(-pid, 'SIGTERM'); } catch { /* Already exited. */ }
                const escalation = setTimeout(() => {
                    try { process.kill(-pid, 'SIGKILL'); } catch { /* Already exited. */ }
                    finish();
                }, 500);
                escalation.unref();
            } else {
                try { item.child.kill('SIGKILL'); } catch { /* Already exited. */ }
                finish();
            }
        });
        return item.closing;
    }

    list(user: User): WorkbenchTerminalSession[] {
        this.pruneClosed();
        const actor = this.store.require<User>('user', user.id);
        assert(['admin', 'operator'].includes(actor.role), 403, 'OPERATOR_REQUIRED', 'Terminale riservato agli operatori.');
        return [...this.sessions.values()]
            .filter(item => item.ownerId === actor.id)
            .map(item => ({ ...item.session }))
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    }

    async open(user: User, serverId: string, rawBody: unknown): Promise<WorkbenchTerminalSession> {
        try {
            return this.acquire(user,serverId,rawBody);
        } catch (error) {
            if (!(error instanceof AppError) || !['TERMINAL_LIMIT','TERMINAL_CAPACITY'].includes(error.code)) throw error;
            // Only retire an unused warm slot for this owner. Wait for it to
            // exit, then recheck permissions, capacity and concurrent opens.
            const idle = [...this.sessions.values()].find(item => item.ownerId === user.id &&
                item.standby && item.session.status === 'running');
            if (!idle) throw error;
            await this.remove(user,idle.session.id);
            return this.acquire(user,serverId,rawBody);
        }
    }

    private acquire(user: User, serverId: string, rawBody: unknown): WorkbenchTerminalSession {
        assert(!this.closingAll, 503, 'SERVER_CLOSING', 'Il servizio è in fase di chiusura.');
        this.pruneClosed();
        const input = object(rawBody ?? {});
        assert(Object.keys(input).every(key => ['path', 'cols', 'rows'].includes(key) || key === 'reuse' && input.reuse === true),
            400, 'TERMINAL_INPUT', 'Parametri terminale non validi.');
        const requestedPath = input.path === undefined ? undefined : str(input.path, 'Cartella', 4096);
        const cols = clampCols(input.cols, 100);
        const rows = clampRows(input.rows, 30);
        const destination = this.workbench.terminalTarget(user, serverId, requestedPath);
        // Two windows can both observe an empty list. Resolve this synchronously
        // after authorization so they cannot create duplicate startup PTYs.
        if (input.reuse === true) {
            const existing = [...this.sessions.values()].findLast(item => item.ownerId === user.id &&
                item.session.serverId === destination.serverId && item.session.cwd === destination.cwd &&
                !item.closing && item.session.status === 'running');
            if (existing) return { ...existing.session };
        }
        assert(this.runningCount(user.id) < MAX_SESSIONS_PER_USER, 429, 'TERMINAL_LIMIT', `Limite di ${MAX_SESSIONS_PER_USER} terminali aperti raggiunto.`);
        assert(this.runningCount() < MAX_GLOBAL_SESSIONS, 429, 'TERMINAL_CAPACITY', 'Troppi terminali aperti sul coordinator. Chiudine uno prima di aprirne un altro.');

        const argv = ['-u', '-c', PTY_HELPER, String(cols), String(rows), destination.target.kind, destination.cwd];
        if (destination.target.kind === 'ssh') {
            const host = destination.target.sshHost;
            assert(host && /^[a-zA-Z0-9_][a-zA-Z0-9_.@-]{0,250}$/.test(host), 400, 'SSH_ALIAS', 'Alias SSH non valido.');
            const port = destination.target.sshPort;
            assert(port === undefined || (Number.isSafeInteger(port) && port >= 1 && port <= 65535), 400, 'SSH_PORT', 'Porta SSH non valida.');
            const remoteShell = `cd ${quoteRemote(destination.cwd)} && if [ -x /bin/bash ]; then exec /bin/bash -il; else exec "\${SHELL:-/bin/sh}" -i; fi`;
            argv.push('/usr/bin/ssh', '-tt', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10',
                '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=2', ...(port !== undefined ? ['-p', String(port)] : []),
                '--', host, remoteShell);
        }

        const child = spawn('/usr/bin/python3', argv, {
            shell: false,
            env: cleanEnvironment(),
            detached: process.platform !== 'win32',
            stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
        });
        const timestamp = now();
        const session: WorkbenchTerminalSession = {
            id: id('term'),
            serverId: destination.serverId,
            serverLabel: destination.label,
            kind: destination.target.kind === 'ssh' ? 'ssh' : 'local',
            cwd: destination.cwd,
            cols,
            rows,
            status: 'running',
            createdAt: timestamp,
            updatedAt: timestamp,
        };
        const item: LiveTerminal = {
            standby: input.reuse === true,
            session,
            ownerId: user.id,
            child,
            ctrl: child.stdio[3] as Writable | undefined,
            decoder: new StringDecoder('utf8'),
            buffer: '',
            pending: '',
            seq: 0,
        };
        this.sessions.set(session.id, item);
        this.touchIdle(item);

        child.stdout?.on('data', (chunk: Buffer) => {
            this.touchIdle(item);
            this.enqueueOutput(item, item.decoder.write(chunk));
        });
        child.stderr?.on('data', (chunk: Buffer) => {
            this.touchIdle(item);
            this.enqueueOutput(item, chunk.toString('utf8'));
        });
        child.stdin?.on('error', () => {});
        item.ctrl?.on('error', () => {});
        child.on('error', error => {
            this.enqueueOutput(item, `\r\n[Errore avvio terminale: ${error.message}]\r\n`);
        });
        child.on('close', (code, sig) => {
            if (item.idleTimer) { clearTimeout(item.idleTimer); item.idleTimer = undefined; }
            clearTimeout(item.warningTimer);
            const tail = item.decoder.end();
            if (tail) item.pending += tail;
            this.flushOutput(item);
            item.session.status = 'closed';
            item.session.exitCode = code;
            item.session.signal = sig;
            item.session.updatedAt = now();
            item.closedAtMs = Date.now();
            this.store.events.emit('event', {
                id: 0,
                ownerId: item.ownerId,
                type: 'terminal.closed',
                data: { sessionId: item.session.id, exitCode: code, signal: sig, ...(item.session.closeReason && {closeReason:item.session.closeReason}) },
                createdAt: item.session.updatedAt,
            });
        });

        return { ...session };
    }

    snapshot(user: User, sessionId: string): WorkbenchTerminalSnapshot {
        const item = this.requireOwned(user, sessionId);
        this.flushOutput(item);
        return { ...item.session, buffer: item.buffer, seq: item.seq };
    }

    write(user: User, sessionId: string, rawData: unknown): void {
        const item = this.requireOwned(user, sessionId);
        assert(item.session.status === 'running', 409, 'TERMINAL_CLOSED', 'La sessione terminale è chiusa.');
        assert(typeof rawData === 'string' && rawData.length > 0 && Buffer.byteLength(rawData, 'utf8') <= MAX_INPUT_BYTES,
            400, 'TERMINAL_INPUT', 'Input terminale non valido o troppo grande.');
        this.touchIdle(item);
        if (!item.child.stdin || item.child.stdin.destroyed) {
            throw new AppError(409, 'TERMINAL_CLOSED', 'La sessione terminale è chiusa.');
        }
        item.standby = false;
        item.child.stdin.write(rawData, 'utf8');
    }

    resize(user: User, sessionId: string, rawCols: unknown, rawRows: unknown): WorkbenchTerminalSession {
        const item = this.requireOwned(user, sessionId);
        const cols = clampCols(rawCols, item.session.cols);
        const rows = clampRows(rawRows, item.session.rows);
        assert(item.session.status === 'running', 409, 'TERMINAL_CLOSED', 'La sessione terminale è chiusa.');
        item.standby = false;
        item.session.cols = cols;
        item.session.rows = rows;
        item.session.updatedAt = now();
        this.touchIdle(item);
        if (item.ctrl && !item.ctrl.destroyed) {
            item.ctrl.write(JSON.stringify({ cols, rows }) + '\n');
        }
        return { ...item.session };
    }

    async remove(user: User, sessionId: string): Promise<void> {
        const item = this.requireOwned(user, sessionId);
        if (item.idleTimer) { clearTimeout(item.idleTimer); item.idleTimer = undefined; }
        if (item.flushTimer) { clearTimeout(item.flushTimer); item.flushTimer = undefined; }
        await this.terminate(item);
        this.sessions.delete(sessionId);
    }

    async close(): Promise<void> {
        this.closingAll = true;
        const items = [...this.sessions.values()];
        for (const item of items) {
            if (item.idleTimer) { clearTimeout(item.idleTimer); item.idleTimer = undefined; }
            if (item.flushTimer) { clearTimeout(item.flushTimer); item.flushTimer = undefined; }
        }
        await Promise.allSettled(items.map(item => this.terminate(item)));
        this.sessions.clear();
    }
}
