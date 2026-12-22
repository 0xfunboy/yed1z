import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash } from 'node:crypto';
import type { Writable } from 'node:stream';

const MAX_OUTPUT = 96_000;
export const GATED_PROCESS = 'const fs=require("node:fs"),cp=require("node:child_process");if(fs.readFileSync(3,"utf8")!=="execute")process.exit(125);const a=JSON.parse(process.argv[1]),n=Number(process.argv[2]||0);const p=cp.spawn(a[0],a.slice(1),{stdio:["inherit","inherit","inherit","ignore",...Array.from({length:n},(_,i)=>4+i)],shell:false});p.on("error",e=>{console.error(e.message);process.exit(127)});p.on("exit",(code,signal)=>{if(signal)process.kill(process.pid,signal);else process.exit(code??1)});';
export interface ProcessResult {
  ok: boolean; output: string; exitCode: number | null; signal: string | null;
  timedOut: boolean; cancelled: boolean; truncated: boolean; outputSha256: string;
  startedAt: string; finishedAt: string;
}
export function cleanEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'TMPDIR', 'SystemRoot', 'COMSPEC', 'PATHEXT']) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  env.GIT_TERMINAL_PROMPT = '0';
  env.GIT_CONFIG_NOSYSTEM = '1';
  return env;
}
/** No shell; bounded output; kills the complete local process group on timeout/cancel. */
export async function runProcess(argv: string[], options: { cwd?: string; signal: AbortSignal; timeoutMs?: number; input?: string; onData?: (data: string) => void; artifactEnvironment?: Record<string, string>; passFiles?: number[]; userSystemd?:boolean; directServerPath?:string; onProcess?: (process: {pid:number;state:'started'|'closed'}) => void }): Promise<ProcessResult> {
  if (!argv.length || argv.length > (options.passFiles ? 24000 : 100) || argv.some(v => typeof v !== 'string' || v.length > 16_384 || v.includes('\0')) || !argv[0]) throw new Error('Invalid configured command argv.');
  if (options.passFiles && (options.passFiles.length > 8 || options.passFiles.some(fd=>!Number.isSafeInteger(fd) || fd < 0))) throw new Error('Invalid inherited execution descriptors.');
  options.signal.throwIfAborted();
  const timeoutMs = options.timeoutMs ?? 90_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 50 || timeoutMs > 1_800_000) throw new Error('Invalid execution timeout.');
  return await new Promise((resolve, reject) => {
    const startedAt = new Date().toISOString();
    const environment = cleanEnvironment();
    if(options.userSystemd && process.platform==='linux' && process.getuid)environment.XDG_RUNTIME_DIR='/run/user/'+process.getuid();
    if (options.directServerPath) {
      environment.PATH = options.directServerPath;
      delete environment.GIT_CONFIG_NOSYSTEM;
    }
    for (const [key, value] of Object.entries(options.artifactEnvironment ?? {})) {
      if (!/^YED1Z_(?:ARTIFACT|PREVIOUS_ARTIFACT)_[A-Z_]+$/u.test(key) || typeof value !== 'string' || value.includes('\0') || value.length > 16384) throw new Error('Invalid artifact environment.');
      environment[key] = value;
    }
    const child = spawn(options.onProcess ? process.execPath : argv[0], options.onProcess ? ['-e', GATED_PROCESS, JSON.stringify(argv), String(options.passFiles?.length ?? 0)] : argv.slice(1), { cwd: options.cwd, shell: false, env: environment, windowsHide: true,
      detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe', options.onProcess ? 'pipe' : 'ignore',...options.passFiles ?? []] }) as ChildProcessWithoutNullStreams;
    let output = '', size = 0, timedOut = false, cancelled = false, stopping = false;
    const digest = createHash('sha256');
    const append = (chunk: Buffer) => {
      size += chunk.length; digest.update(chunk); const text = chunk.toString('utf8');
      output = (output + text).slice(-MAX_OUTPUT); options.onData?.(text);
    };
    const stop = () => {
      if (stopping) return; stopping = true;
      const pid = child.pid;
      if (pid && process.platform !== 'win32') {
        try { process.kill(-pid, 'SIGTERM'); } catch { /* Already exited. */ }
        const escalation = setTimeout(() => { try { process.kill(-pid, 'SIGKILL'); } catch { /* Already exited. */ } }, 500);
        escalation.unref();
      } else child.kill('SIGKILL');
    };
    const onAbort = () => { cancelled = true; stop(); };
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
    options.signal.addEventListener('abort', onAbort, { once: true });
    const cleanup = () => { clearTimeout(timer); options.signal.removeEventListener('abort', onAbort); };
    child.on('spawn', () => {
      if (!options.onProcess) return;
      const gate = child.stdio[3] as Writable;
      try { if (child.pid) options.onProcess({ pid: child.pid, state: 'started' }); gate.end('execute'); }
      catch (error) { gate.end(); cleanup(); stop(); reject(error); }
    });
    child.stdio[3]?.on('error', () => {});
    child.stdout.on('data', append); child.stderr.on('data', append);
    child.stdin.on('error', () => {});
    child.on('error', error => { cleanup(); reject(error); });
    child.on('close', (code, signal) => {
      cleanup(); try { if (options.onProcess && child.pid) options.onProcess({ pid: child.pid, state: 'closed' }); } catch (error) { reject(error); return; }
      resolve({ ok: code === 0 && !timedOut && !cancelled, output, exitCode: code, signal, timedOut, cancelled,
        truncated: size > MAX_OUTPUT, outputSha256: digest.digest('hex'), startedAt, finishedAt: new Date().toISOString() });
    });
    child.stdin.end(options.input ?? '');
    if (options.signal.aborted) onAbort();
  });
}
