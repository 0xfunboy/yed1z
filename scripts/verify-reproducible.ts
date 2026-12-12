import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildRoot, sourceRoot } from './build-root.ts';
import { compareBuilds } from './verify-release.ts';

const repeat = mkdtempSync(join(tmpdir(), 'yed1z-repeat-'));
try {
    // Vary both the destination and file permissions of the fresh rebuild.
    process.umask(process.umask() === 0o077 ? 0o022 : 0o077);
    for (const script of ['build', 'package-vsix']) {
        execFileSync(process.execPath, [join(sourceRoot, 'scripts', script + '.ts')], {
            cwd: sourceRoot, stdio: 'inherit',
            env: { ...process.env, TZ: 'Pacific/Auckland', YED1Z_BUILD_DIR: repeat },
        });
    }
    process.stdout.write(JSON.stringify(await compareBuilds(buildRoot, repeat), null, 2) + '\n');
} finally {
    rmSync(repeat, { recursive: true, force: true });
}
