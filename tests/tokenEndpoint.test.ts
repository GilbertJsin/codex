import bcrypt from 'bcrypt';
import request from 'supertest';
import { buildApp, insertUser, useTestDB, usersCollection } from './helpers';
import { CODE_VERIFIER, exchange, issueCode, PASSWORD, REDIRECT_URI, signIn, token, verifyTorchlitToken } from './torchlitTokens';

useTestDB();

let userId: string;

beforeEach(async () => {
    userId = (await insertUser('player', { password: await bcrypt.hash(PASSWORD, 4) })).toString();
});

describe('POST /api/auth/token, authorization_code grant', () => {
    it('swaps a code for a Torchlit access token on the same Session, and a refresh token', async () => {
        const { cookie, sid } = await signIn();
        const code = await issueCode(cookie);

        const res = await exchange(code);

        expect(res.status).toBe(200);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.body).toEqual({
            access_token: expect.any(String),
            token_type: 'Bearer',
            expires_in: 600,
            refresh_token: expect.any(String),
        });
        const claims = verifyTorchlitToken(res.body.access_token);
        expect(claims).toMatchObject({ sub: userId, preferred_username: 'player', sid, aud: 'torchlit' });
        expect(claims.exp! - claims.iat!).toBe(600);
    });

    it('refuses a code used a second time, and leaves the Session signed in', async () => {
        const { cookie } = await signIn();
        const code = await issueCode(cookie);
        expect((await exchange(code)).status).toBe(200);

        const res = await exchange(code);

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: 'invalid_grant' });
        expect((await request(buildApp()).post('/api/auth/refresh-token').set('Cookie', cookie)).status).toBe(200);
    });

    it.each([
        ['a code that was never issued', { code: 'made-up-code' }],
        ['a code_verifier that does not match the challenge', { code_verifier: CODE_VERIFIER.replace(/^./, 'x') }],
        ['a redirect_uri other than the one the code was issued for', { redirect_uri: 'https://torchlit.test/other' }],
    ])('answers 400 invalid_grant, for %s', async (_, override) => {
        const { cookie } = await signIn();
        const code = await issueCode(cookie);

        const res = await exchange(code, override);

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: 'invalid_grant' });
    });

    it('uses the code up even when the code_verifier is wrong', async () => {
        const { cookie } = await signIn();
        const code = await issueCode(cookie);
        await exchange(code, { code_verifier: CODE_VERIFIER.replace(/^./, 'x') });

        expect((await exchange(code)).body).toEqual({ error: 'invalid_grant' });
    });

    it('answers invalid_grant once the Session has ended, after the code was issued', async () => {
        const { cookie } = await signIn();
        const code = await issueCode(cookie);
        await request(buildApp()).post('/api/auth/signout').set('Cookie', cookie);

        const res = await exchange(code);

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: 'invalid_grant' });
    });

    it('answers invalid_grant once the User no longer exists', async () => {
        const { cookie } = await signIn();
        const code = await issueCode(cookie);
        await (await usersCollection()).deleteMany({});

        const res = await exchange(code);

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: 'invalid_grant' });
    });

    it.each([
        ['code', { code: undefined }],
        ['code_verifier', { code_verifier: undefined }],
        ['redirect_uri', { redirect_uri: undefined }],
    ])('answers 400 invalid_request, for a missing %s', async (_, override) => {
        const { cookie } = await signIn();
        const code = await issueCode(cookie);
        const form = Object.fromEntries(Object.entries({ grant_type: 'authorization_code', code, code_verifier: CODE_VERIFIER,
            redirect_uri: REDIRECT_URI, ...override }).filter(([, value]) => value !== undefined)) as Record<string, string>;

        const res = await token(form);

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: 'invalid_request' });
    });
});

describe('POST /api/auth/token, grant_type', () => {
    it('answers 400 invalid_request without a grant_type', async () => {
        const res = await token({ code: 'x' });

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: 'invalid_request' });
    });

    it('answers 400 unsupported_grant_type for a grant Codex does not offer', async () => {
        const res = await token({ grant_type: 'client_credentials' });

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: 'unsupported_grant_type' });
    });
});

describe('POST /api/auth/token, client authentication', () => {
    it.each([
        ['no client credentials', null],
        ['a wrong client secret', `Basic ${Buffer.from('torchlit:wrong').toString('base64')}`],
        ['an unknown client id', `Basic ${Buffer.from('other:torchlit-test-secret-at-least-32-characters').toString('base64')}`],
    ])('answers 401 invalid_client, for %s, and keeps the code usable', async (_, authorization) => {
        const { cookie } = await signIn();
        const code = await issueCode(cookie);

        const res = await token({ grant_type: 'authorization_code', code, code_verifier: CODE_VERIFIER, redirect_uri: REDIRECT_URI }, authorization);

        expect(res.status).toBe(401);
        expect(res.body).toEqual({ error: 'invalid_client' });
        expect(res.headers['cache-control']).toBe('no-store');
        expect((await exchange(code)).status).toBe(200);
    });

    it('accepts client_id and client_secret as form parameters', async () => {
        const { cookie } = await signIn();
        const code = await issueCode(cookie);

        const res = await token({ grant_type: 'authorization_code', code, code_verifier: CODE_VERIFIER, redirect_uri: REDIRECT_URI,
            client_id: 'torchlit', client_secret: 'torchlit-test-secret-at-least-32-characters' }, null);

        expect(res.status).toBe(200);
    });
});
