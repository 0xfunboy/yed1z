import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { isAbsolute } from 'node:path';

/** Read the engine key on demand so the operator can replace it atomically.
 * The node owns the path. Do not retain the key, log it or expose OS errors. */
export function nodeSecret(file: string): string {
    try {
        if (typeof file !== 'string' || !isAbsolute(file) || !process.getuid || realpathSync.native(file) !== file)
            throw new Error();
        const before = lstatSync(file);
        if (!before.isFile()) throw new Error();
        const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
            const info = fstatSync(fd);
            if (!info.isFile() || info.dev !== before.dev || info.ino !== before.ino || info.nlink !== 1 ||
                info.uid !== process.getuid() || (info.mode & 0o077) !== 0 || info.size < 1 || info.size > 4096)
                throw new Error();
            const bytes = Buffer.alloc(info.size + 1);
            const count = readSync(fd, bytes, 0, bytes.length, 0);
            if (count !== info.size || fstatSync(fd).ctimeMs !== info.ctimeMs) throw new Error();
            const secret = bytes.toString('utf8', 0, count).split(/\r?\n/).map(line => line.trim())
                .find(line => line && !line.startsWith('#'));
            if (!secret || !/^[\x21-\x7e]{24,2048}$/.test(secret)) throw new Error();
            return secret;
        } finally { closeSync(fd); }
    } catch {
        throw new Error('Credenziale privata del motore non disponibile.');
    }
}
