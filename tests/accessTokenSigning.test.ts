import bcrypt from 'bcrypt';
import { generateKeyPairSync } from 'crypto';
import { writeFileSync } from 'fs';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import path from 'path';
import request from 'supertest';
import { initSigningKeys, jwkThumbprint, signingKeys } from '../src/util/signingKeys';
import { buildApp, insertUser, makeToken, useTestDB } from './helpers';

useTestDB();

const PASSWORD = 'hunter22';
const app = buildApp();

const listUsers = (token: string) => request(app).get('/api/admin/users').set('Authorization', `Bearer ${token}`);
const header = (token: string) => jwt.decode(token, { complete: true })!.header;
// Every claim a valid token has, so each test below breaks only the thing it is about.
const payloadFor = (_id: ObjectId) => ({ sub: _id.toString(), preferred_username: 'EvasiveJsin', iss: 'https://codex.test', aud: 'codex', sid: new ObjectId().toString() });

let adminID: ObjectId;
beforeEach(async () => {
    adminID = await insertUser('EvasiveJsin', { isAdmin: true, password: await bcrypt.hash(PASSWORD, 4) });
});

describe('signed access tokens', () => {
    it('signs in with an RS256 token whose kid is the current key', async () => {
        const res = await request(app).post('/api/auth/signin').send({ username: 'EvasiveJsin', password: PASSWORD, salt: '' });

        expect(res.status).toBe(200);
        expect(header(res.body.accessToken)).toEqual({ alg: 'RS256', typ: 'JWT', kid: signingKeys().current.kid });
        expect(() => jwt.verify(res.body.accessToken, signingKeys().current.publicKey, { algorithms: ['RS256'] })).not.toThrow();
    });

    it('carries the standard claims and the private ones, without a nested user claim', async () => {
        const res = await request(app).post('/api/auth/signin').send({ username: 'EvasiveJsin', password: PASSWORD, salt: '' });

        const claims = <jwt.JwtPayload> jwt.decode(res.body.accessToken);
        expect(Object.keys(claims).sort()).toEqual(['aud', 'exp', 'iat', 'iss', 'preferred_username', 'sid', 'sub']);
        expect(claims).toMatchObject({ sub: adminID.toString(), preferred_username: 'EvasiveJsin', iss: 'https://codex.test', aud: 'codex' });
        expect(claims.exp! - claims.iat!).toBe(600);
    });

    it('hands an existing Session an RS256 token on its next refresh', async () => {
        const signIn = await request(app).post('/api/auth/signin').send({ username: 'EvasiveJsin', password: PASSWORD, salt: '' });
        const cookie = (signIn.headers['set-cookie'] as unknown as string[]).find(c => c.startsWith('_refresh_token='))!.split(';')[0];

        const res = await request(app).post('/api/auth/refresh-token').set('Cookie', cookie);

        expect(res.status).toBe(200);
        expect(header(res.body.accessToken)).toMatchObject({ alg: 'RS256', kid: signingKeys().current.kid });
        expect((await listUsers(res.body.accessToken)).status).toBe(200);
    });
});

describe('verifyToken', () => {
    it('accepts a token from signAccessToken', async () => {
        expect((await listUsers(makeToken(adminID, 'EvasiveJsin'))).status).toBe(200);
    });

    it('rejects an HS256 token, even one carrying the current kid', async () => {
        const token = jwt.sign(payloadFor(adminID), 'old-jwt-secret', { algorithm: 'HS256', keyid: signingKeys().current.kid, expiresIn: '600s' });

        expect((await listUsers(token)).status).toBe(401);
    });

    it('rejects an HS256 token signed with the public key as the secret', async () => {
        const publicPem = <string> signingKeys().current.publicKey.export({ type: 'spki', format: 'pem' });
        const token = jwt.sign(payloadFor(adminID), publicPem, { algorithm: 'HS256', keyid: signingKeys().current.kid, expiresIn: '600s' } as jwt.SignOptions & { allowInsecureKeySizes?: boolean });

        expect((await listUsers(token)).status).toBe(401);
    });

    it('rejects an RS256 token without a kid', async () => {
        const token = jwt.sign(payloadFor(adminID), signingKeys().current.privateKey, { algorithm: 'RS256', expiresIn: '600s' });

        expect((await listUsers(token)).status).toBe(401);
    });

    it('rejects an RS256 token whose kid is not one of its keys', async () => {
        const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
        const token = jwt.sign(payloadFor(adminID), privateKey, { algorithm: 'RS256', keyid: jwkThumbprint(publicKey), expiresIn: '600s' });

        expect((await listUsers(token)).status).toBe(401);
    });

    it('rejects a token signed by another key under the current kid', async () => {
        const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
        const token = jwt.sign(payloadFor(adminID), privateKey, { algorithm: 'RS256', keyid: signingKeys().current.kid, expiresIn: '600s' });

        expect((await listUsers(token)).status).toBe(401);
    });

    it('rejects a token that expired a second ago', async () => {
        const now = Math.floor(Date.now() / 1000);
        const token = jwt.sign({ ...payloadFor(adminID), iat: now - 601, exp: now - 1 }, signingKeys().current.privateKey, { algorithm: 'RS256', keyid: signingKeys().current.kid });

        expect((await listUsers(token)).status).toBe(401);
    });

    const signedWith = (claims: object) =>
        jwt.sign(claims, signingKeys().current.privateKey, { algorithm: 'RS256', keyid: signingKeys().current.kid, expiresIn: '600s' });

    it('rejects a token from another issuer', async () => {
        expect((await listUsers(signedWith({ ...payloadFor(adminID), iss: 'https://elsewhere.test' }))).status).toBe(401);
    });

    it('rejects a token without an issuer', async () => {
        const { iss, ...claims } = payloadFor(adminID);
        expect((await listUsers(signedWith(claims))).status).toBe(401);
    });

    it('rejects a token for another audience', async () => {
        expect((await listUsers(signedWith({ ...payloadFor(adminID), aud: 'torchlit' }))).status).toBe(401);
    });

    it('rejects a token without an audience', async () => {
        const { aud, ...claims } = payloadFor(adminID);
        expect((await listUsers(signedWith(claims))).status).toBe(401);
    });

    it('rejects a token in the old shape, with a nested user claim and no sub', async () => {
        const { sub, preferred_username, ...claims } = payloadFor(adminID);
        expect((await listUsers(signedWith({ ...claims, user: { _id: adminID, username: 'EvasiveJsin' } }))).status).toBe(401);
    });

    it('accepts a token signed by the previous key', async () => {
        const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
        const dir = <string> process.env.KEYS_DIR;
        writeFileSync(path.join(dir, 'previous.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
        initSigningKeys(dir);
        const token = jwt.sign(payloadFor(adminID), privateKey, { algorithm: 'RS256', keyid: jwkThumbprint(publicKey), expiresIn: '600s' });

        expect((await listUsers(token)).status).toBe(200);
    });
});
