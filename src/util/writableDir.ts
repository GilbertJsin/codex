import { accessSync, constants, mkdirSync, statSync } from 'fs';

// Makes sure the folder set by the environment variable `variable` exists and can be written to.
// Creates only the leaf directory: Node's recursive mkdir loops forever when a parent can't be
// created (a KEYS_DIR under /proc, say). Any failure, a missing parent included, means not writable.
export const ensureWritableDir = (variable: string, dir: string) => {
    try {
        try {
            mkdirSync(dir, { mode: 0o700 });
        } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
        }
        if (!statSync(dir).isDirectory()) throw new Error('not a directory');
        accessSync(dir, constants.W_OK);
    } catch {
        throw new Error(`${variable} ${dir} is not writable`);
    }
};
