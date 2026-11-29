import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** The baseline describes the original finding; each rerun identifies its own checkout. */
export function auditSource() {
  const baselineHead = '2b05ccf478c0b15fa9053823c8ba3dc453ea93ca';
  const cwd = fileURLToPath(new URL('../../', import.meta.url));
  try {
    const git = (...args: string[]) => execFileSync('git', args, {cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim();
    return {baselineHead, observedHead: git('rev-parse', 'HEAD'), trackedCheckoutDirty: Boolean(git('status', '--porcelain', '--untracked-files=no')), checkout: 'git'};
  } catch {
    return {baselineHead, observedHead: null, trackedCheckoutDirty: null, checkout: 'git-unavailable'};
  }
}
