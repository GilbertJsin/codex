import bcrypt from 'bcrypt';
import { ObjectId } from 'mongodb';
import request from 'supertest';
import { buildApp, insertUser, useTestDB, usersCollection } from './helpers';
import { exchange, issueCode, PASSWORD, refresh, secondsLater, signInToTorchlit, verifyTorchlitToken } from './torchlitTokens';
import { resetPassword } from '../src/services/passwordReset';
import { onSessionsEnded } from '../src/services/sessionsEnded';
import { revokeSessionByTorchlitToken } from '../src/services/sessions';

useTestDB();

let userId: string;

// The Sessions announced as ended from now on.
const endedSessions = () => {
    const ended: string[] = [];
    onSessionsEnded(ids => { ended.push(...ids); });
    return ended;
};

beforeEach(async () => {
    userId = (await insertUser('player', { password: await bcrypt.hash(PASSWORD, 4) })).toString();
});

describe('POST /api/auth/token, refresh_token grant', () => {
    it('answers a new Torchlit access token on the same Session, and a new refresh token', async () => {
        const { sid, refreshToken } = await signInToTorchlit();

        const res = await refresh(refreshToken);

        expect(res.status).toBe(200);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.body).toEqual({
            access_token: expect.any(String),
            token_type: 'Bearer',
            expires_in: 600,
            refresh_token: expect.any(String),
        });
        expect(res.body.refresh_token).not.toBe(refreshToken);
        expect(verifyTorchlitToken(res.body.access_token)).toMatchObject({ sub: userId, preferred_username: 'player', sid });
    });

    it('rotates on every use: the new refresh token works next', async () => {
        const { refreshToken } = await signInToTorchlit();
        const first = await refresh(refreshToken);

        const second = await refresh(first.body.refresh_token);

        expect(second.status).toBe(200);
        expect(second.body.refresh_token).toEqual(expect.any(String));
    });

    it('still answers an access token for the previous refresh token inside the 30 s grace, but no refresh token', async () => {
        const { sid, refreshToken } = await signInToTorchlit();
        await refresh(refreshToken);

        const res = await secondsLater(20, () => refresh(refreshToken));

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ access_token: expect.any(String), token_type: 'Bearer', expires_in: 600 });
        expect(verifyTorchlitToken(res.body.access_token).sid).toBe(sid);
    });

    it('refuses the previous refresh token after the grace window', async () => {
        const { refreshToken } = await signInToTorchlit();
        await refresh(refreshToken);

        const res = await secondsLater(31, () => refresh(refreshToken));

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: 'invalid_grant' });
    });

    it('extends the Session, as a Codex refresh does', async () => {
        const { refreshToken } = await signInToTorchlit();
        const DAY = 24 * 60 * 60;

        const later = await secondsLater(80 * DAY, () => refresh(refreshToken));
        const muchLater = await secondsLater(160 * DAY, () => refresh(later.body.refresh_token));

        expect(later.status).toBe(200);
        expect(muchLater.status).toBe(200);
    });

    it('fails once the Session has expired', async () => {
        const { refreshToken } = await signInToTorchlit();

        const res = await secondsLater(91 * 24 * 60 * 60, () => refresh(refreshToken));

        expect(res.body).toEqual({ error: 'invalid_grant' });
    });

    it('refuses a Codex refresh cookie, and Codex refuses a Torchlit refresh token', async () => {
        const { cookie, refreshToken } = await signInToTorchlit();

        const asTorchlit = await refresh(cookie.replace('_refresh_token=', ''));
        const asCodex = await request(buildApp()).post('/api/auth/refresh-token').set('Cookie', `_refresh_token=${refreshToken}`);

        expect(asTorchlit.body).toEqual({ error: 'invalid_grant' });
        expect(asCodex.status).toBe(401);
    });

    it('keeps working while Codex refreshes its own cookie on the same Session', async () => {
        const { cookie, refreshToken } = await signInToTorchlit();
        expect((await request(buildApp()).post('/api/auth/refresh-token').set('Cookie', cookie)).status).toBe(200);

        expect((await refresh(refreshToken)).status).toBe(200);
    });

    it('stops working once another Torchlit Sign-in on the Session replaces it', async () => {
        const { cookie, refreshToken } = await signInToTorchlit();
        const again = await exchange(await issueCode(cookie));
        expect(again.status).toBe(200);

        expect((await refresh(refreshToken)).body).toEqual({ error: 'invalid_grant' });
        expect((await refresh(again.body.refresh_token)).status).toBe(200);
    });

    it('answers 400 invalid_request without a refresh_token', async () => {
        const res = await refresh(undefined as unknown as string);

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: 'invalid_request' });
    });
});

describe('POST /api/auth/token, refresh_token grant, once the Session has ended', () => {
    it('fails after the person signs out of Codex on that device', async () => {
        const { cookie, refreshToken } = await signInToTorchlit();
        await request(buildApp()).post('/api/auth/signout').set('Cookie', cookie);

        expect((await refresh(refreshToken)).body).toEqual({ error: 'invalid_grant' });
    });

    it('fails after the person signs out everywhere', async () => {
        const { accessToken, refreshToken } = await signInToTorchlit();
        await request(buildApp()).post('/api/auth/signout-all').set('Authorization', `Bearer ${accessToken}`);

        expect((await refresh(refreshToken)).body).toEqual({ error: 'invalid_grant' });
    });

    it('fails after a Password Reset', async () => {
        const { refreshToken } = await signInToTorchlit();
        await resetPassword(new ObjectId(userId), 'temporary-password');

        expect((await refresh(refreshToken)).body).toEqual({ error: 'invalid_grant' });
    });

    it('fails after a Password Change on another device, which ends the other Sessions', async () => {
        const { refreshToken } = await signInToTorchlit();
        const other = await signInToTorchlit();
        await request(buildApp()).post('/api/auth/change-password').set('Authorization', `Bearer ${other.accessToken}`)
            .send({ currentPassword: PASSWORD, newPassword: 'correct-horse' }).expect(204);

        expect((await refresh(refreshToken)).body).toEqual({ error: 'invalid_grant' });
        expect((await refresh(other.refreshToken)).status).toBe(200);
    });

    it('fails once the User no longer exists, and ends the Session', async () => {
        const { sid, refreshToken } = await signInToTorchlit();
        await (await usersCollection()).deleteMany({});
        const ended = endedSessions();

        expect((await refresh(refreshToken)).body).toEqual({ error: 'invalid_grant' });
        expect(ended).toEqual([sid]);
    });
});

describe('revokeSessionByTorchlitToken', () => {
    it('ends the Session the Torchlit refresh token names, for Codex too, and announces it', async () => {
        const ended = endedSessions();
        const { cookie, sid, refreshToken } = await signInToTorchlit();

        await revokeSessionByTorchlitToken(refreshToken);

        expect(ended).toContain(sid);
        expect((await refresh(refreshToken)).body).toEqual({ error: 'invalid_grant' });
        expect((await request(buildApp()).post('/api/auth/refresh-token').set('Cookie', cookie)).status).toBe(401);
    });

    it('also takes the previous refresh token inside the grace window', async () => {
        const { sid, refreshToken } = await signInToTorchlit();
        const rotated = await refresh(refreshToken);
        const ended = endedSessions();

        await revokeSessionByTorchlitToken(refreshToken);

        expect(ended).toContain(sid);
        expect((await refresh(rotated.body.refresh_token)).body).toEqual({ error: 'invalid_grant' });
    });

    it('does nothing for a token that names no Session', async () => {
        const { refreshToken } = await signInToTorchlit();
        const ended = endedSessions();

        await revokeSessionByTorchlitToken('not-a-token');

        expect(ended).toEqual([]);
        expect((await refresh(refreshToken)).status).toBe(200);
    });
});
