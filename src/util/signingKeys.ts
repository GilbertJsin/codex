import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, KeyObject } from 'crypto';
import { accessSync, constants, existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import path from 'path';
import logger from '../logger';

// Access tokens are signed with RS256 by a private key that never leaves Codex (docs/adr/0002).
// KEYS_DIR holds at most current.pem (signs) and previous.pem (still verifies after a rotation).
// Both are PKCS#8 private keys with mode 0600; public keys are derived here, never stored.

export const SIGNING_ALGORITHM = 'RS256';
const MODULUS_LENGTH = 2048;
const DEFAULT_KEYS_DIR = 'keys';

export type KeySlot = 'current' | 'previous';

export interface SigningKey {
    slot: KeySlot,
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
    const publicKey = createPublicKey(privateKey);
    return { slot, kid: jwkThumbprint(publicKey), privateKey, publicKey };
};

const generateCurrentKey = (dir: string) => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: MODULUS_LENGTH });
    // 'wx' so an existing file is never overwritten.
    writeFileSync(keyFile(dir, 'current'), privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
};

const ensureWritableDir = (dir: string) => {
    try {
        mkdirSync(dir, { recursive: true, mode: 0o700 });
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

let loaded: SigningKeys | undefined;

// Loads the keys from KEYS_DIR (default ./keys) and keeps them for signAccessToken and verifyToken.
// Called on start so a bad KEYS_DIR stops Codex before it serves anything.
export const initSigningKeys = (dir: string = process.env.KEYS_DIR || DEFAULT_KEYS_DIR): SigningKeys => {
    loaded = loadSigningKeys(dir);
    return loaded;
};

export const signingKeys = (): SigningKeys => loaded ?? initSigningKeys();
