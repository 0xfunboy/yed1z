import type { Stats } from 'node:fs';
import { protectedPath, sha256 } from './workspace.ts';

/** Home browsing has a stricter boundary than ordinary project code tools. */
export function workbenchProtectedPath(value: string): boolean {
    return protectedPath(value.toLowerCase()) || value.split(/[\\/]/u).some(part =>
        ['.local', '.config', '.cache', '.gemini', '.antigravity', '.vscode-server', '.npm', '.docker', '.kube', '.copilot', '.claude', '.codeium', '.cursor', '.cursor-server', '.continue', '.aws', '.azure'].includes(part.toLowerCase()) ||
        /^\.(?:antigravity|vscode-server|cursor|windsurf)(?:[-].*)?$/iu.test(part) ||
        /^(?:\.netrc|\.npmrc|\.pypirc|\.git-credentials|\.bash_history|\.zsh_history|\.python_history|master\.key|control\.sqlite(?:-wal|-shm)?)$/iu.test(part));
}
export function directoryIdentity(entry: Stats): string {
    return sha256(JSON.stringify([entry.dev, entry.ino, entry.birthtimeMs]));
}
