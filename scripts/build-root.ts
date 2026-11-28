import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const sourceRoot = fileURLToPath(new URL('../', import.meta.url));

// A checkout served by an older coordinator can build and test a complete
// candidate without publishing individual assets into the live HTTP directory.
const localSetting = path.join(sourceRoot, '.yed1z-build-dir');
const configured = process.env.YED1Z_BUILD_DIR ?? (existsSync(localSetting) ? readFileSync(localSetting, 'utf8').trim() : '');
export const buildRoot = path.resolve(sourceRoot, configured || '.');
