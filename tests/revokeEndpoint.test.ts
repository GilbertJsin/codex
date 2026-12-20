import bcrypt from 'bcrypt';
import request from 'supertest';
import { buildApp, insertUser, useTestDB } from './helpers';
import { BASIC, PASSWORD, refresh, signInToTorchlit } from './torchlitTokens';

useTestDB();

const revoke = (form: Record<string, string>, authorization: string | null = BASIC) => {
    const req = request(buildApp()).post('/api/auth/revoke').type('form').send(form);
    return authorization ? req.set('Authorization', authorization) : req;
};

const codexRefresh = (cookie: string) => request(buildApp()).post('/api/auth/refresh-token').set('Cookie', cookie);

beforeEach(async () => {
    await insertUser('player', { password: await bcrypt.hash(PASSWORD, 4) });
});

describe('POST /api/auth/revoke', () => {
    it('ends the Session, so Torchlit\'s next refresh fails and Codex on that device is signed out too', async () => {
        const { cookie, refreshToken } = await signInToTorchlit();

        const res = await revoke({ token: refreshToken });

        expect(res.status).toBe(200);
        expect((await refresh(refreshToken)).body).toEqual({ error: 'invalid_grant' });
        expect((await codexRefresh(cookie)).status).toBe(401);
    });

    it('answers 200 for a token that names no Session, and ends nothing (RFC 7009 section 2.2)', async () => {
        const { cookie, refreshToken } = await signInToTorchlit();

        const res = await revoke({ token: 'not-a-token' });

        expect(res.status).toBe(200);
        expect((await refresh(refreshToken)).status).toBe(200);
        expect((await codexRefresh(cookie)).status).toBe(200);
    });

    it('answers 200 when the token was already revoked', async () => {
        const { refreshToken } = await signInToTorchlit();
        await revoke({ token: refreshToken });

        expect((await revoke({ token: refreshToken })).status).toBe(200);
    });

    it('ignores token_type_hint, whatever it says', async () => {
        const { refreshToken } = await signInToTorchlit();

        expect((await revoke({ token: refreshToken, token_type_hint: 'access_token' })).status).toBe(200);
        expect((await refresh(refreshToken)).body).toEqual({ error: 'invalid_grant' });
    });

    it('does not end the Session for a Codex refresh cookie\'s token', async () => {
        const { cookie, refreshToken } = await signInToTorchlit();

        expect((await revoke({ token: cookie.split('=')[1] })).status).toBe(200);
        expect((await refresh(refreshToken)).status).toBe(200);
    });

    it('answers 400 invalid_request without a token', async () => {
        const res = await revoke({});

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: 'invalid_request' });
    });

    it('answers 401 invalid_client, with a Basic challenge, for wrong client credentials, and ends nothing', async () => {
        const { refreshToken } = await signInToTorchlit();

        const res = await revoke({ token: refreshToken }, `Basic ${Buffer.from('torchlit:wrong').toString('base64')}`);

        expect(res.status).toBe(401);
        expect(res.body).toEqual({ error: 'invalid_client' });
        expect(res.headers['www-authenticate']).toMatch(/^Basic/);
        expect((await refresh(refreshToken)).status).toBe(200);
    });

    it('answers 401 invalid_client without client credentials', async () => {
        const { refreshToken } = await signInToTorchlit();

        const res = await revoke({ token: refreshToken }, null);

        expect(res.status).toBe(401);
        expect(res.headers['www-authenticate']).toBeUndefined();
        expect((await refresh(refreshToken)).status).toBe(200);
    });

    it('accepts the client credentials as form parameters', async () => {
        const { refreshToken } = await signInToTorchlit();

        const res = await revoke({ token: refreshToken, client_id: 'torchlit', client_secret: 'torchlit-test-secret-at-least-32-characters' }, null);

        expect(res.status).toBe(200);
        expect((await refresh(refreshToken)).body).toEqual({ error: 'invalid_grant' });
    });
});
