import { createPublicKey } from 'crypto';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { ObjectId } from 'mongodb';
import { buildApp, makeToken } from './helpers';
import { initSigningKeys, loadSigningKeys, rotateKeys } from '../src/util/signingKeys';

const app = buildApp();

const fetchJwks = () => request(app).get('/.well-known/jwks.json');

describe('GET /.well-known/jwks.json', () => {
    afterEach(() => {
        // Back to this test file's own KEYS_DIR.
        initSigningKeys();
    });

    it('publishes the current public key with its kid, unauthenticated and cacheable for 5 minutes', async () => {
        const keys = initSigningKeys();

        const res = await fetchJwks();

        expect(res.status).toBe(200);
        expect(res.headers['cache-control']).toBe('public, max-age=300');
        expect(res.body.keys).toHaveLength(1);
        const [jwk] = res.body.keys;
        expect(jwk).toMatchObject({ kty: 'RSA', kid: keys.current.kid, alg: 'RS256', use: 'sig', e: 'AQAB' });
        expect(jwk.n).toMatch(/^[A-Za-z0-9_-]+$/);
    });

    it('never publishes private key material', async () => {
        const res = await fetchJwks();

        for (const jwk of res.body.keys) {
            for (const member of ['d', 'p', 'q', 'dp', 'dq', 'qi']) {
                expect(jwk).not.toHaveProperty(member);
            }
        }
    });

    it('lets a verifier check an access token with the key whose kid is in the token header', async () => {
        const token = makeToken(new ObjectId(), 'player');

        const res = await fetchJwks();

        const { kid } = jwt.decode(token, { complete: true })!.header;
        const jwk = res.body.keys.find((k: { kid: string }) => k.kid === kid);
        const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
        expect(() => jwt.verify(token, publicKey, { algorithms: ['RS256'] })).not.toThrow();
    });

    it('publishes the current and the previous key after a rotation', async () => {
        const dir = mkdtempSync(path.join(tmpdir(), 'codex-jwks-'));
        const before = loadSigningKeys(dir);
        rotateKeys(dir);
        const keys = initSigningKeys(dir);

        const res = await fetchJwks();

        expect(res.body.keys.map((k: { kid: string }) => k.kid)).toEqual([keys.current.kid, before.current.kid]);
        expect(keys.previous?.kid).toBe(before.current.kid);
    });
});
