import { spawn } from 'node:child_process';
import { lstat, readdir } from 'node:fs/promises';
import type { Writable } from 'node:stream';
import path from 'node:path';
import { GATED_PROCESS } from './process.ts';
import type { GitCheckout } from '../git-contracts.ts';
import { AppError, assert, str } from '../util.ts';
export const sha = /^[a-f0-9]{40,64}$/u;
export interface RunOptions { auth?: string; network?: boolean; signal: AbortSignal; onStart?: (pid: number) => void; onClose?: (pid: number) => void }
/** All network operations run in a newly-created private bare repository.
 * Only that process receives the selected account's Authorization header. */
export async function git(cwd: string, args: string[], options: RunOptions) {
    options.signal.throwIfAborted();
    const auth = options.auth;
    const command = ['--no-optional-locks', '-c','core.hooksPath=/dev/null', '-c','core.fsmonitor=false', '-c','submodule.recurse=false',
        '-c','maintenance.auto=false', '-c','gc.auto=0', '-c','credential.helper=', '-c','http.followRedirects=false',
        ...(auth ? ['--config-env=http.extraHeader=YED1Z_GIT_HEADER'] : []), ...args];
    return await new Promise<{ code: number; out: string }>((resolve, reject) => {
        const gated = !!options.onStart;
        const child = spawn(gated ? process.execPath : 'git', gated ? ['-e', GATED_PROCESS, JSON.stringify(['git',...command])] : command,
            { cwd, shell: false, detached: true, stdio: ['ignore','pipe','pipe','pipe'], env: {
            PATH: process.env.PATH, HOME: '/dev/null', LC_ALL: 'C', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
            GIT_ATTR_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: options.network ? 'https:http' : 'file',
            ...(auth ? { YED1Z_GIT_HEADER: auth } : {}) } });
        let bytes = 0; const parts: Buffer[] = [];
        const stop = () => { if (child.pid) try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already exited */ } };
        const timer = setTimeout(stop, 60000);
        options.signal.addEventListener('abort', stop, { once: true });
        const clean = () => { clearTimeout(timer); options.signal.removeEventListener('abort', stop); };
        const gate = child.stdio[3] as Writable;
        gate.on('error',()=>{});
        child.once('spawn', () => {
            try {
                if (options.signal.aborted || !child.pid) { gate.end(); stop(); return; }
                options.onStart?.(child.pid);
                gate.end(gated ? 'execute' : undefined);
            } catch { gate.end(); stop(); }
        });
        child.stdout!.on('data', (chunk: Buffer) => { bytes += chunk.length; if (bytes <= 2_000_000) parts.push(chunk); else stop(); });
        // A remote controls its stderr. Never log it, return it, or persist it in an event.
        child.stderr!.resume();
        child.once('error', () => { clean(); reject(new AppError(502,'GIT_EXEC','Git non disponibile sul coordinator.')); });
        child.once('close', code => { clean(); try { if (child.pid) options.onClose?.(child.pid); } catch (error) { reject(error); return; } resolve({ code: code ?? -1, out: Buffer.concat(parts).toString('utf8').trimEnd() }); });
    });
}
export async function checked(cwd: string, args: string[], opts: RunOptions) {
    const result = await git(cwd, args, opts);
    assert(result.code === 0, 409, 'GIT_COMMAND', 'Operazione Git rifiutata. Controlla accesso al repository, ramo e stato della copia locale.');
    return result.out;
}
export function validBranch(value: unknown): string {
    const name = str(value,'Ramo Git',200);
    assert(/^[a-zA-Z0-9_][a-zA-Z0-9._/-]*$/u.test(name) && !name.includes('..') && !name.includes('//') &&
        !name.split('/').some(part => !part || part.startsWith('.') || part.endsWith('.lock') || part.endsWith('.')) && name !== 'HEAD',
        400,'GIT_BRANCH','Ramo Git non valido.');
    return name;
}
export function endpoint(raw: string, origins: string[]): string {
    const ssh = /^git@([a-zA-Z0-9.-]+):(.+)$/u.exec(raw);
    const input = ssh ? 'https://' + ssh[1] + '/' + ssh[2] : raw;
    assert(/^https?:\/\//u.test(input) && !/[\\\s%?#]/u.test(input), 400,'GIT_URL','Indica un repository HTTPS su un servizio Git abilitato.');
    let url: URL;
    try { url = new URL(input); } catch { throw new AppError(400,'GIT_URL','Indirizzo repository non valido.'); }
    assert(origins.includes(url.origin) && !url.username && !url.password && !url.search && !url.hash &&
        /^\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)+[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/u.test(url.pathname) && !input.split('/').some(p => p === '.' || p === '..'),
        400, 'GIT_URL', 'Repository non ammesso. Usa un host abilitato e un percorso organizzazione/repository senza credenziali.');
    return url.origin + url.pathname.replace(/\.git$/u,'') + '.git';
}
export async function inspect(root: string, origins: string[], signal: AbortSignal): Promise<GitCheckout> {
    const opts = {signal}, dot = await lstat(path.join(root,'.git')).catch(() => undefined);
    if (!dot) return (await readdir(root)).length ? {state:'unavailable',reason:'not-repository'} : {state:'empty'};
    if (!dot.isDirectory()) return {state:'unavailable',reason:'linked-worktree'};
    // Local repository config is workspace input. Arbitrary filters, includes,
    // URL rewrites, helpers and external status programs must never execute.
    const config = await git(root, ['config','--local','--no-includes','--name-only','--list'],opts);
    if (config.code || config.out.split('\n').some(k => !/^(?:core\.(?:repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks|autocrlf)|remote\.[^\s]+\.(?:url|fetch|pushurl)|branch\.[^\s]+\.(?:remote|merge|pushremote|description|vscode-merge-base)|user\.(?:name|email)|pull\.ff|push\.default|init\.defaultbranch)$/iu.test(k)))
        return {state:'unavailable',reason:'custom-git-config'};
    const raw = await git(root,['config','--local','--get','remote.origin.url'],opts);
    let repository: string | undefined;
    if (raw.code === 0) { try { repository = endpoint(raw.out, origins); } catch { /* Never expose an unsanitized URL. */ } }
    const pushUrls = await git(root,['config','--local','--get-all','remote.origin.pushurl'],opts);
    const splitPushUrl = pushUrls.code === 0 && pushUrls.out.split('\n').some(raw => {
        try {return endpoint(raw,origins) !== repository;} catch {return true;}
    });
    const branch = await git(root,['symbolic-ref','--short','-q','HEAD'],opts);
    const rev = await git(root,['rev-parse','--verify','HEAD'],opts);
    const tracking = branch.code ? undefined : await git(root,['rev-parse','--verify','refs/remotes/origin/'+validBranch(branch.out)],opts);
    const trackingHead = tracking && sha.test(tracking.out) ? tracking.out : undefined;
    const head = sha.test(rev.out) ? rev.out : undefined;
    const [files, recent, difference] = await Promise.all([
        checked(root,['status','--porcelain=v1','--ignore-submodules=all'],opts),
        head ? git(root,['log','-8','--no-decorate','--format=%H%x00%aI%x00%s',head,'--'],opts) : undefined,
        trackingHead && head ? git(root,['rev-list','--left-right','--count',head+'...'+trackingHead,'--'],opts) : undefined
    ]);
    const commits = recent?.code === 0 ? recent.out.split('\n').flatMap(row => {
        const [id,date,subject]=row.split('\0');
        return id && date && sha.test(id) && Number.isFinite(Date.parse(date)) ? [{id,date,subject:(subject??'').slice(0,240)}] : [];
    }) : undefined;
    const counts = difference?.code === 0 && /^(\d+)\s+(\d+)$/u.exec(difference.out);
    return { state:'repository', repository, trackingHead, ...(splitPushUrl ? {splitPushUrl:true} : {}), branch:branch.code ? undefined : branch.out, head, dirty:!!files,
        changedFiles:files ? files.split('\n').length : 0, recentCommits:commits, ...(counts ? {ahead:Number(counts[1]),behind:Number(counts[2])} : {}) };
}
