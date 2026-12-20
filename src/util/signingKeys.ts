import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, KeyObject } from 'crypto';
import { accessSync, constants, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'fs';
import path from 'path';
import logger from '../logger';

// Access tokens are signed with RS256 by a private key that never leaves Codex (docs/adr/0002).
// KEYS_DIR holds at most current.pem (signs) and previous.pem (still verifies after a rotation).
// Both are PKCS#8 private keys with mode 0600; public keys are derived here, never stored.

export const SIGNING_ALGORITHM = 'RS256';
const MODULUS_LENGTH = 2048;
const DEFAULT_KEYS_DIR = 'keys';

type KeySlot = 'current' | 'previous';

export interface SigningKey {
    kid: string,
    privateKey: KeyObject,
    publicKey: KeyObject,
}

export interface SigningKeys {
    current: SigningKey,
    previous?: SigningKey,
    // current first, then previous if there is one: the keys that verify (and that JWKS publishes).
    all: SigningKey[],
    findByKid: (kid: string) => SigningKey | undefined,
}

const keyFile = (dir: string, slot: KeySlot) => path.join(dir, `${slot}.pem`);

// RFC 7638: SHA-256 over the required RSA members in lexicographic order, base64url-encoded.
export const jwkThumbprint = (publicKey: KeyObject): string => {
    const { e, n } = publicKey.export({ format: 'jwk' });
    return createHash('sha256').update(JSON.stringify({ e, kty: 'RSA', n })).digest('base64url');
};

const readKey = (dir: string, slot: KeySlot): SigningKey | undefined => {
    const file = keyFile(dir, slot);
    if (!existsSync(file)) return undefined;

    let privateKey: KeyObject;
    try {
        privateKey = createPrivateKey(readFileSync(file));
    } catch {
        // Deliberately not passing the cause on: it could quote the file's contents.
        throw new Error(`${file} is not a readable private key`);
    }
    if (privateKey.asymmetricKeyType !== 'rsa') {
        throw new Error(`${file} is not an RSA key`);
    }
    // jsonwebtoken refuses to sign with a shorter key, so catch it here rather than at every sign-in.
    const bits = privateKey.asymmetricKeyDetails?.modulusLength ?? 0;
    if (bits < MODULUS_LENGTH) {
        throw new Error(`${file} is a ${bits}-bit RSA key; at least ${MODULUS_LENGTH} bits are required`);
    }
    const publicKey = createPublicKey(privateKey);
    return { kid: jwkThumbprint(publicKey), privateKey, publicKey };
};

const generateKeyPem = (): string => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: MODULUS_LENGTH });
    return <string> privateKey.export({ type: 'pkcs8', format: 'pem' });
};

const generateCurrentKey = (dir: string) => {
    // 'wx' so an existing file is never overwritten.
    writeFileSync(keyFile(dir, 'current'), generateKeyPem(), { mode: 0o600, flag: 'wx' });
};

// Writes a temp file next to file, then renames it over file, so file is always either the old key or the new one.
const replaceKeyFile = (file: string, pem: string | Buffer) => {
    const temp = `${file}.tmp`;
    rmSync(temp, { force: true });
    writeFileSync(temp, pem, { mode: 0o600, flag: 'wx' });
    renameSync(temp, file);
};

// Creates only the leaf directory: Node's recursive mkdir loops forever when a parent can't be
// created (a KEYS_DIR under /proc, say). Any failure, a missing parent included, means not writable.
const ensureWritableDir = (dir: string) => {
    try {
        try {
            mkdirSync(dir, { mode: 0o700 });
        } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
        }
        if (!statSync(dir).isDirectory()) throw new Error('not a directory');
        accessSync(dir, constants.W_OK);
    } catch {
        throw new Error(`KEYS_DIR ${dir} is not writable`);
    }
};

// Reads the keys in dir, generating current.pem first if it is missing.
export const loadSigningKeys = (dir: string): SigningKeys => {
    ensureWritableDir(dir);

    if (!existsSync(keyFile(dir, 'current'))) {
        generateCurrentKey(dir);
        logger.info(`generated a new signing key at ${keyFile(dir, 'current')}`);
    }

    const current = <SigningKey> readKey(dir, 'current');
    const previous = readKey(dir, 'previous');
    const all = previous ? [current, previous] : [current];

    return {
        current,
        previous,
        all,
        findByKid: (kid: string) => all.find(key => key.kid === kid),
    };
};

// A token lives 600 s; a key that stopped signing more recently may still have tokens in flight.
const RECENT_ROTATION_MS = 10 * 60 * 1000;

export interface Rotation {
    current: string,
    previous?: string,
    // Set when the dropped key stopped signing under 10 minutes ago, so tokens it signed may still be in use.
    warning?: string,
}

// Drops previous.pem, moves current.pem to previous.pem and generates a new current.pem.
// Each step replaces a file in one rename, in an order that never leaves KEYS_DIR without current.pem;
// previous.pem is only replaced when there is a current.pem to take its place. Codex reads KEYS_DIR only on start, so the rotation applies at the next restart.
export const rotateKeys = (dir: string): Rotation => {
    ensureWritableDir(dir);
    const current = keyFile(dir, 'current');
    const previous = keyFile(dir, 'previous');

    let warning: string | undefined;
    if (existsSync(previous) && existsSync(current)) {
        // current.pem was created by the last rotation, which is when previous.pem stopped signing.
        const sinceLastRotation = Date.now() - statSync(current).mtimeMs;
        if (sinceLastRotation < RECENT_ROTATION_MS) {
            warning = `the dropped key stopped signing ${Math.floor(sinceLastRotation / 1000)} s ago, under 10 minutes: access tokens it signed stop verifying once Codex restarts`;
        }
    }

    const newKey = generateKeyPem();
    if (existsSync(current)) replaceKeyFile(previous, readFileSync(current));
    replaceKeyFile(current, newKey);

    const keys = loadSigningKeys(dir);
    return { current: keys.current.kid, previous: keys.previous?.kid, warning };
};

// How the startup log and yarn rotate-keys name the keys: "current key <kid>, previous key <kid>".
export const describeKeys = ({ current, previous }: { current: string, previous?: string }): string =>
    `current key ${current}${previous ? `, previous key ${previous}` : ''}`;

let loaded: SigningKeys | undefined;

export const configuredKeysDir = (): string => process.env.KEYS_DIR || DEFAULT_KEYS_DIR;

// Loads the keys from KEYS_DIR (default ./keys) and keeps them for signAccessToken and verifyToken.
// Called on start so a bad KEYS_DIR stops Codex before it serves anything.
export const initSigningKeys = (dir: string = configuredKeysDir()): SigningKeys => {
    loaded = loadSigningKeys(dir);
    return loaded;
};

export const signingKeys = (): SigningKeys => loaded ?? initSigningKeys();
