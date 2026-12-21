// The limit on failed client authentication at /api/auth/token and /api/auth/revoke. Its own file:
// the limiter counts per IP for the whole file, and every supertest request comes from the same one.
import bcrypt from 'bcrypt';
import request from 'supertest';
import { buildApp, insertUser, useTestDB } from './helpers';
import { BASIC, PASSWORD, refresh, signInToTorchlit, token } from './torchlitTokens';

useTestDB();

const WRONG_SECRET = `Basic ${Buffer.from('torchlit:wrong').toString('base64')}`;

const revoke = (form: Record<string, string>, authorization: string) =>
    request(buildApp()).post('/api/auth/revoke').type('form').send(form).set('Authorization', authorization);

beforeEach(async () => {
    await insertUser('player', { password: await bcrypt.hash(PASSWORD, 4) });
});

// Runs in order: the first test spends no failed authentication, the second spends them all.
describe('the client authentication limit', () => {
    it('never limits Torchlit\'s own requests, however many, nor spends the sign-in budget', async () => {
        let { refreshToken } = await signInToTorchlit();
        // more than the sign-in limit of 100 an hour
        for (let i = 0; i < 101; i++) {
            const res = await refresh(refreshToken);
            expect(res.status).toBe(200);
            refreshToken = res.body.refresh_token;
        }
        // a failed grant is not a failed client authentication
        for (let i = 0; i < 11; i++) {
            expect((await refresh('not-a-token')).status).toBe(400);
        }
        expect((await revoke({ token: 'not-a-token' }, BASIC)).status).toBe(200);

        const signIn = await request(buildApp()).post('/api/auth/signin').send({ username: 'player', password: PASSWORD, salt: '' });
        expect(signIn.status).toBe(200);
    });

    it('answers 429 temporarily_unavailable after 10 failed client authentications, at either endpoint', async () => {
        for (let i = 0; i < 5; i++) {
            expect((await token({ grant_type: 'refresh_token', refresh_token: 'x' }, WRONG_SECRET)).status).toBe(401);
            expect((await revoke({ token: 'x' }, WRONG_SECRET)).status).toBe(401);
        }

        for (const res of [await token({ grant_type: 'refresh_token', refresh_token: 'x' }, WRONG_SECRET), await revoke({ token: 'x' }, WRONG_SECRET)]) {
            expect(res.status).toBe(429);
            expect(res.body).toEqual({ error: 'temporarily_unavailable' });
            expect(res.headers['cache-control']).toBe('no-store');
        }
    });
});
