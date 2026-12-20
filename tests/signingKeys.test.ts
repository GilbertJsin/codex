import { spawnSync } from 'child_process';
import { createPrivateKey, generateKeyPairSync, KeyObject } from 'crypto';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { loadSigningKeys, rotateKeys } from '../src/util/signingKeys';

const tempKeysDir = () => mkdtempSync(path.join(tmpdir(), 'codex-keys-'));

// The RSA public key from RFC 7638 section 3.1, with its published thumbprint.
const RFC7638_JWK = {
    kty: 'RSA',
    n: '0vx7agoebGcQSuuPiLJXZptN9nndrQmbXEps2aiAFbWhM78LhWx4cbbfAAtVT86zwu1RK7aPFFxuhDR1L6tSoc_BJECPebWKRXjBZCiFV4n3oknjhMstn64tZ_2W-5JsGY4Hc5n9yBXArwl93lqt7_RN5w6Cf0h4QyQ5v-65YGjQR0_FDW2QvzqY368QQMicAtaSqzs8KJZgnYb9c7d0zgdAZHzu6qMQvRL5hajrn1n91CbOpbISD08qNLyrdkt-bFTWhAI4vMQFh6WeZu0fM4lFd2NcRwr3XPksINHaQ-G_xBniIqbw0Ls1jF44-csFCur-kEgU8awapJzKnqDKgw',
    e: 'AQAB',
    d: 'X4cTteJY_gn4FYPsXB8rdXix5vwsg1FLN5E3EaG6RJoVH-HLLKD9M7dx5oo7GURknchnrRweUkC7hT5fJLM0WbFAKNLWY2vv7B6NqXSzUvxT0_YSfqijwp3RTzlBaCxWp4doFk5N2o8Gy_nHNKroADIkJ46pRUohsXywbReAdYaMwFs9tv8d_cPVY3i07a3t8MN6TNwm0dSawm9v47UiCl3Sk5ZiG7xojPLu4sbg1U2jx4IBTNBznbJSzFHK66jT8bgkuqsk0GjskDJk19Z4qwjwbsnn4j2WBii3RL-Us2lGVkY8fkFzme1z0HbIkfz0Y6mqnOYtqc0X4jfcKoAC8Q',
    p: '83i-7IvMGXoMXCskv73TKr8637FiO7Z27zv8oj6pbWUQyLPQBQxtPVnwD20R-60eTDmD2ujnMt5PoqMrm8RfmNhVWDtjjMmCMjOpSXicFHj7XOuVIYQyqVWlWEh6dN36GVZYk93N8Bc9vY41xy8B9RzzOGVQzXvNEvn7O0nVbfs',
    q: '3dfOR9cuYq-0S-mkFLzgItgMEfFzB2q3hWehMuG0oCuqnb3vobLyumqjVZQO1dIrdwgTnCdpYzBcOfW5r370AFXjiWft_NGEiovonizhKpo9VVS78TzFgxkIdrecRezsZ-1kYd_s1qDbxtkDEgfAITAG9LUnADun4vIcb6yelxk',
    dp: 'G4sPXkc6Ya9y8oJW9_ILj4xuppu0lzi_H7VTkS8xj5SdX3coE0oimYwxIi2emTAue0UOa5dpgFGyBJ4c8tQ2VF402XRugKDTP8akYhFo5tAA77Qe_NmtuYZc3C3m3I24G2GvR5sSDxUyAN2zq8Lfn9EUms6rY3Ob8YeiKkTiBj0',
    dq: 's9lAH9fggBsoFR8Oac2R_E2gw282rT2kGOAhvIllETE1efrA6huUUvMfBcMpn8lqeW6vzznYY5SSQF7pMdC_agI3nG8Ibp1BUb0JUiraRNqUfLhcQb_d9GF4Dh7e74WbRsobRonujTYN1xCaP6TO61jvWrX-L18txXw494Q_cgk',
    qi: 'GyM_p6JrXySiz1toFgKbWV-JdI3jQ4ypu9rbMWx3rQJBfmt0FoYzgUIZEVFEcOqwemRN81zoDAaa-Bk0KWNGDjJHZDdDmFhW3AN7lI-puxk_mHZGJ11rxyR8O55XLSe3SPmRfKwZI6yU24ZxvQKFYItdldUKGzO6Ia6zTKhAVRU',
};
const RFC7638_THUMBPRINT = 'NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs';

const writeKey = (dir: string, name: string, jwk: object) => {
    const pem = createPrivateKey({ key: jwk as any, format: 'jwk' }).export({ type: 'pkcs8', format: 'pem' });
    writeFileSync(path.join(dir, name), pem, { mode: 0o600 });
};

describe('signing keys', () => {
    it('generates current.pem as a 2048-bit RSA PKCS#8 key with mode 0600 when it is missing', () => {
        const dir = tempKeysDir();

        const keys = loadSigningKeys(dir);

        const file = path.join(dir, 'current.pem');
        expect(existsSync(file)).toBe(true);
        expect(statSync(file).mode & 0o777).toBe(0o600);
        const pem = readFileSync(file, 'utf8');
        expect(pem).toMatch(/^-----BEGIN PRIVATE KEY-----/);
        const key = createPrivateKey(pem);
        expect(key.asymmetricKeyType).toBe('rsa');
        expect(key.asymmetricKeyDetails?.modulusLength).toBe(2048);
        expect(keys.current.kid).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    it('stores only the private key and derives the public key at load time', () => {
        const dir = tempKeysDir();

        const keys = loadSigningKeys(dir);

        expect(readFileSync(path.join(dir, 'current.pem'), 'utf8')).not.toMatch(/PUBLIC KEY/);
        expect(keys.current.publicKey).toBeInstanceOf(KeyObject);
        expect(keys.current.publicKey.type).toBe('public');
    });

    it('keeps an existing current.pem across loads', () => {
        const dir = tempKeysDir();

        const first = loadSigningKeys(dir);
        const second = loadSigningKeys(dir);

        expect(second.current.kid).toBe(first.current.kid);
    });

    it('uses the RFC 7638 JWK thumbprint as kid', () => {
        const dir = tempKeysDir();
        writeKey(dir, 'current.pem', RFC7638_JWK);

        expect(loadSigningKeys(dir).current.kid).toBe(RFC7638_THUMBPRINT);
    });

    it('loads previous.pem when present, next to current', () => {
        const dir = tempKeysDir();
        writeKey(dir, 'previous.pem', RFC7638_JWK);

        const keys = loadSigningKeys(dir);

        expect(keys.previous?.kid).toBe(RFC7638_THUMBPRINT);
        expect(keys.all.map(k => k.kid)).toEqual([keys.current.kid, RFC7638_THUMBPRINT]);
        expect(keys.findByKid(RFC7638_THUMBPRINT)).toBe(keys.previous);
        expect(keys.findByKid(keys.current.kid)).toBe(keys.current);
        expect(keys.findByKid('unknown')).toBeUndefined();
    });

    it('has no previous key when previous.pem is absent', () => {
        const keys = loadSigningKeys(tempKeysDir());

        expect(keys.previous).toBeUndefined();
        expect(keys.all).toEqual([keys.current]);
    });

    it('creates the keys directory when it does not exist yet', () => {
        const dir = path.join(tempKeysDir(), 'keys');

        loadSigningKeys(dir);

        expect(existsSync(path.join(dir, 'current.pem'))).toBe(true);
    });

    it('refuses to load when the parent of the keys directory does not exist', () => {
        const dir = path.join(tempKeysDir(), 'missing', 'keys');

        expect(() => loadSigningKeys(dir)).toThrow(/not writable/);
    });

    it('refuses to load when the keys directory is not writable, even if current.pem exists', () => {
        const dir = tempKeysDir();
        loadSigningKeys(dir);
        chmodSync(dir, 0o500);
        try {
            expect(() => loadSigningKeys(dir)).toThrow(/not writable/);
        } finally {
            chmodSync(dir, 0o700);
        }
    });

    it('names the file when current.pem is not a valid key', () => {
        const dir = tempKeysDir();
        writeFileSync(path.join(dir, 'current.pem'), 'not a key', { mode: 0o600 });

        expect(() => loadSigningKeys(dir)).toThrow(/current\.pem/);
    });

    it('refuses an RSA key under 2048 bits, naming the file', () => {
        const dir = tempKeysDir();
        const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 1024 });
        writeFileSync(path.join(dir, 'current.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });

        expect(() => loadSigningKeys(dir)).toThrow(/current\.pem is a 1024-bit RSA key; at least 2048 bits are required/);
    });
});

// Run as child processes with a timeout: a KEYS_DIR whose parent can't be created once hung
// Node's recursive mkdir forever, and a hang in-process would stall the whole suite.
describe('a KEYS_DIR that cannot be created', () => {
    const UNCREATABLE = '/proc/codex-keys';
    const TIMEOUT_MS = 30000;

    // node itself rather than npx, so the timeout's SIGKILL reaches the process that would spin.
    const run = (script: string) => spawnSync(process.execPath, [require.resolve('ts-node/dist/bin'), '--transpile-only', script], {
        cwd: path.join(__dirname, '..'),
        env: { ...process.env, KEYS_DIR: UNCREATABLE, PINO_LOG_LEVEL: 'info' },
        encoding: 'utf8',
        timeout: TIMEOUT_MS,
        killSignal: 'SIGKILL',
    });

    it('stops yarn rotate-keys with an error instead of hanging', () => {
        const result = run('src/bin/rotateKeys.ts');

        expect(result.signal).toBeNull();
        expect(result.status).toBe(1);
        expect(result.stderr).toMatch(/not writable/);
    }, TIMEOUT_MS + 5000);

    it('stops Codex on start instead of hanging', () => {
        const result = run('src/index.ts');

        expect(result.signal).toBeNull();
        expect(result.status).toBe(1);
        expect(result.stdout + result.stderr).toMatch(/not writable/);
    }, TIMEOUT_MS + 5000);
});

describe('rotating the signing keys', () => {
    const MINUTE = 60 * 1000;

    // Backdates current.pem, which rotateKeys creates, to when the last rotation happened.
    const lastRotatedAgo = (dir: string, ms: number) => {
        const then = new Date(Date.now() - ms);
        utimesSync(path.join(dir, 'current.pem'), then, then);
    };

    it('moves current to previous and generates a new current', () => {
        const dir = tempKeysDir();
        const before = loadSigningKeys(dir);

        rotateKeys(dir);

        const after = loadSigningKeys(dir);
        expect(after.previous?.kid).toBe(before.current.kid);
        expect(after.current.kid).not.toBe(before.current.kid);
        expect(statSync(path.join(dir, 'current.pem')).mode & 0o777).toBe(0o600);
        expect(statSync(path.join(dir, 'previous.pem')).mode & 0o777).toBe(0o600);
    });

    it('drops the old previous key, so at most two keys remain', () => {
        const dir = tempKeysDir();
        writeKey(dir, 'previous.pem', RFC7638_JWK);
        const before = loadSigningKeys(dir);

        rotateKeys(dir);

        const after = loadSigningKeys(dir);
        expect(after.previous?.kid).toBe(before.current.kid);
        expect(after.all.map(k => k.kid)).not.toContain(RFC7638_THUMBPRINT);
        expect(after.all).toHaveLength(2);
    });

    it('keeps previous.pem when there is no current.pem to replace it', () => {
        const dir = tempKeysDir();
        writeKey(dir, 'previous.pem', RFC7638_JWK);

        const result = rotateKeys(dir);

        const after = loadSigningKeys(dir);
        expect(after.previous?.kid).toBe(RFC7638_THUMBPRINT);
        expect(result).toMatchObject({ current: after.current.kid, previous: RFC7638_THUMBPRINT });
    });

    it('leaves only current.pem and previous.pem behind', () => {
        const dir = tempKeysDir();
        loadSigningKeys(dir);

        rotateKeys(dir);
        rotateKeys(dir);

        expect(readdirSync(dir).sort()).toEqual(['current.pem', 'previous.pem']);
    });

    it('warns when the dropped key stopped signing under 10 minutes ago', () => {
        const dir = tempKeysDir();
        loadSigningKeys(dir);
        rotateKeys(dir);
        lastRotatedAgo(dir, 9 * MINUTE);

        expect(rotateKeys(dir).warning).toMatch(/10 minutes/);
    });

    it('does not warn when the dropped key stopped signing 10 minutes ago or more', () => {
        const dir = tempKeysDir();
        loadSigningKeys(dir);
        rotateKeys(dir);
        lastRotatedAgo(dir, 11 * MINUTE);

        expect(rotateKeys(dir).warning).toBeUndefined();
    });

    it('does not warn when there is no previous key to drop, however new current is', () => {
        const dir = tempKeysDir();
        loadSigningKeys(dir);

        expect(rotateKeys(dir).warning).toBeUndefined();
    });

    it('reports the new current kid and the kid it kept as previous', () => {
        const dir = tempKeysDir();
        const before = loadSigningKeys(dir);

        const result = rotateKeys(dir);

        const after = loadSigningKeys(dir);
        expect(result).toMatchObject({ current: after.current.kid, previous: before.current.kid });
    });
});
