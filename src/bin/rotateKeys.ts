import dotenv from 'dotenv';
import { configuredKeysDir, describeKeys, rotateKeys } from '../util/signingKeys';

// `yarn rotate-keys`: rotates the access token signing keys in KEYS_DIR (docs/adr/0002).
// Run it where Codex runs, with the same KEYS_DIR, then restart Codex to apply it.
dotenv.config();

const dir = configuredKeysDir();
try {
    const rotation = rotateKeys(dir);
    console.log(`rotated the signing keys in ${dir}: new ${describeKeys(rotation)}`);
    if (rotation.warning) console.warn(`warning: ${rotation.warning}`);
    console.log('restart Codex to start signing with the new key');
} catch (err) {
    console.error(`cannot rotate the signing keys in ${dir}: ${(err as Error).message}`);
    process.exit(1);
}
