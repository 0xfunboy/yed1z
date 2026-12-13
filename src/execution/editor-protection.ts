import { lstat, opendir, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { AppError } from '../util.ts';

type Platform = 'linux' | 'darwin' | 'win32';
export interface EditorProtection {
    readonly platform: Platform;
    readonly home: string;
    /** Local user settings. Never take these from a model, job or project. */
    readonly protectedFolders: readonly string[];
    readonly windowsSystem?: readonly string[];
    readonly windowsLocal?: string;
}

const deny = (message = 'Il percorso è protetto oppure contiene dati protetti.'): never => {
    throw new AppError(403, 'EDITOR_PROTECTED', message);
};
const invalidSettings = () => deny('Controlla le cartelle protette di YED1Z. Usa percorsi assoluti locali o relativi alla cartella utente con ~/.');
const paths = (platform: Platform) => platform === 'win32' ? path.win32 : path.posix;

function validAbsolute(platform: Platform, value: string): boolean {
    if (typeof value !== 'string' || /[\x00-\x1f\x7f]/u.test(value)) return false;
    if (platform !== 'win32') return value.startsWith('/') && !value.split('/').includes('..');
    // No drive-relative paths, device namespaces, UNC, ADS, DOS short names
    // or components that Windows would silently reinterpret.
    return /^[a-z]:[\\/]/iu.test(value) && !value.slice(3).split(/[\\/]/u).some(part => part !== '.' &&
        (/[<>:"|?*]|[. ]$/u.test(part) || /~\d+(?:\.|$)/u.test(part) ||
         /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part)));
}

export function editorProtection(folders: readonly string[] = [], platform: Platform = process.platform as Platform,
    home = homedir(), env: NodeJS.ProcessEnv = process.env): EditorProtection {
    if (!['win32','darwin','linux'].includes(platform) || !validAbsolute(platform,home) || !Array.isArray(folders))
        return invalidSettings();
    const os = paths(platform);
    const protectedFolders = new Set<string>();
    for (const raw of folders) {
        if (typeof raw !== 'string' || raw !== raw.trim() || /[*?]/u.test(raw)) return invalidSettings();
        const value = raw === '~' || raw.startsWith('~/') || platform === 'win32' && raw.startsWith('~\\')
            ? home + raw.slice(1) : raw;
        if (!validAbsolute(platform,value)) return invalidSettings();
        protectedFolders.add(os.normalize(value));
    }
    const policy = {platform,home:os.normalize(home),protectedFolders:[...protectedFolders]};
    if (platform !== 'win32') return policy;
    const windowsSystem = [env.SystemRoot, env.windir, env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432,
        env.ProgramData, env.APPDATA].filter((value): value is string => !!value);
    const windowsLocal = env.LOCALAPPDATA;
    if (windowsSystem.some(folder => !validAbsolute(platform,folder)) || windowsLocal && !validAbsolute(platform,windowsLocal))
        return invalidSettings();
    return {...policy,windowsSystem,windowsLocal};
}

// Use whole components. Windows and macOS must also work on case-insensitive
// volumes, including decomposed Unicode filenames on macOS.
function key(platform: Platform, absolute: string): string {
    let value = paths(platform).normalize(absolute);
    if (platform === 'win32') value = value.replaceAll('\\','/');
    if (platform !== 'linux') value = value.toLowerCase();
    if (platform === 'darwin') value = value.normalize('NFC').replace(/^\/private(?=\/(?:var|tmp|etc)(?:\/|$))/u,'');
    return value.replace(/\/$/u,'');
}
const inside = (target: string, root: string) => target === root || target.startsWith(root+'/');
// Moving a parent directory also moves every protected descendant.
// A parent may still be a working directory for a native command. Isolated
// writable mounts, file operations and destructive targets use the stricter default.
const blocked = (target: string, folder: string, cwd: boolean) => inside(target,folder) || !cwd && inside(folder,target);

const userPrivate = new Set([
    '.ssh','.gnupg','.aws','.azure','.config','.local','.docker','.kube','.cloudflared','.vscode','.vscode-server',
    '.vscode-insiders','.codex','.claude','.gitconfig','.git-credentials','.netrc','.npmrc','.profile','.bash_profile',
    '.bashrc','.zprofile','.zshrc','.bash_history','.zsh_history'
]);
const personalRoots = new Set(['desktop','documents','downloads','pictures','music','videos','movies','onedrive','public']);
function protectedHome(platform: Platform, target: string, profile: string, cwd: boolean): boolean {
    if (inside(profile,target)) return !cwd;
    if (!inside(target,profile)) return false;
    const child = target.slice(profile.length+1);
    if (userPrivate.has(child.split('/')[0]) || !cwd && personalRoots.has(child.toLowerCase())) return true;
    if (platform === 'darwin') return inside(child,'library');
    return platform === 'win32' && inside(child,'appdata') && !child.startsWith('appdata/local/temp/');
}

function protectedSystem(policy: EditorProtection, target: string, cwd: boolean): boolean {
    const {platform} = policy;
    if (platform === 'win32') {
        if (/^[a-z]:$/u.test(target) || /^[a-z]:\/users$/u.test(target)) return true;
        if (/^[a-z]:\/(?:windows|program files(?: \(x86\))?|programdata|boot|efi|recovery|system volume information|\$recycle\.bin|pagefile\.sys|swapfile\.sys|hiberfil\.sys|bootmgr)(?:\/|$)/u.test(target)) return true;
        if (policy.windowsSystem?.some(folder => blocked(target,key(platform,folder),cwd))) return true;
        if (!policy.windowsLocal) return false;
        const local = key(platform,policy.windowsLocal);
        return blocked(target,local,cwd) && !target.startsWith(local+'/temp/');
    }
    if (!target || /^\/(?:home|users|Users|mnt|media|tmp|srv|opt|root)$/u.test(target)) return true;
    if (/^\/(?:bin|sbin|boot|dev|etc|lib(?:32|64|x32)?|proc|run|sys|usr)(?:\/|$)/u.test(target)) return true;
    if (platform === 'darwin' && (/^\/(?:applications|system|library|network|cores)(?:\/|$)/u.test(target) ||
        target === '/private' || /^\/volumes(?:\/[^/]+)?$/u.test(target))) return true;
    if (target.startsWith('/var/tmp/') || platform === 'darwin' && target.startsWith('/var/folders/')) return false;
    return inside(target,'/var');
}

interface PathOptions {
    workingDirectory?: boolean;
    /** The isolated executor masks private entries in its workspace mount. */
    writableMount?: boolean;
}

function privateEntry(name: string): boolean {
    return /^(?:\.git|\.ssh|\.gnupg)$/iu.test(name) ||
        /^\.env(?:\.|$)/iu.test(name) && !/^\.env\.(?:example|sample|template)$/iu.test(name);
}

export function protectedEditorPath(policy: EditorProtection, absolute: string, options: PathOptions = {}): boolean {
    const cwd = options.workingDirectory === true;
    const {platform} = policy;
    if (!validAbsolute(platform,absolute)) return true;
    const target = key(platform,absolute);
    return target.split('/').some(privateEntry) || protectedSystem(policy,target,cwd) ||
        protectedHome(platform,target,key(platform,policy.home),cwd) ||
        policy.protectedFolders.some(folder => blocked(target,key(platform,folder),cwd));
}

/** Preserve a missing suffix for new files and future protected directories.
 * A dangling symlink or an inaccessible parent is not evidence that a path is safe. */
async function canonical(absolute: string, mutation = false) {
    let existing = absolute;
    while (true) {
        const entry = await lstat(existing).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') throw error;
        });
        if (entry) {
            if (mutation && !entry.isDirectory() && (existing === absolute
                ? !entry.isFile() || entry.nlink !== 1 : !entry.isSymbolicLink())) return deny();
            return {
                absolute: path.join(await realpath(existing),path.relative(existing,absolute)),
                directory: existing === absolute && entry.isDirectory()
            };
        }
        const parent = path.dirname(existing);
        if (parent === existing) return deny();
        existing = parent;
    }
}

/** Re-evaluate the live filesystem at the mutation boundary, including the
 * targets of user-configured aliases. This is a path guard, not a process sandbox. */
export async function checkEditorMutation(policy: EditorProtection, absolute: string, options: PathOptions = {}): Promise<void> {
    const cwd = options.workingDirectory === true;
    const {platform} = policy;
    if (platform !== process.platform || protectedEditorPath(policy,absolute,options)) deny();
    try {
        const resolved = await canonical(absolute,true);
        const target = key(platform,resolved.absolute);
        const profile = key(platform,(await canonical(policy.home)).absolute);
        if (target !== key(platform,absolute) || protectedHome(platform,target,profile,cwd)) deny();
        for (const folder of policy.protectedFolders) {
            if (blocked(target,key(platform,(await canonical(folder)).absolute),cwd)) deny();
        }
        // Removing the container removes its private entries too. Only inspect
        // immediate names, with the same ceiling as a workbench listing.
        if (resolved.directory && !cwd && options.writableMount !== true) {
            let count = 0;
            for await (const item of await opendir(absolute,{bufferSize:256})) {
                if (++count > 20_000) deny('Troppi elementi da verificare. Scegli una sottocartella.');
                if (privateEntry(item.name)) deny();
            }
        }
    } catch (error) {
        if (error instanceof AppError) throw error;
        deny('Operazione bloccata. Non è stato possibile verificare il percorso o le cartelle protette.');
    }
}
