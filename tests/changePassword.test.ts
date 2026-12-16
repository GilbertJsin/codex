import bcrypt from 'bcrypt';
import request from 'supertest';
import { buildApp, insertUser, useTestDB, usersCollection } from './helpers';

useTestDB();

const PASSWORD = 'hunter22';
const NEW_PASSWORD = 'correct-horse';
const app = buildApp();

const signInWith = (password: string) => request(app).post('/api/auth/signin')
    .set('User-Agent', 'jest-device')
    .send({ username: 'player', password, salt: '' });

const signIn = async () => {
    const res = await signInWith(PASSWORD);
    expect(res.status).toBe(200);
    const setCookie = (res.headers['set-cookie'] as unknown as string[]).find(c => c.startsWith('_refresh_token='))!;
    return { accessToken: <string> res.body.accessToken, cookie: setCookie.split(';')[0] };
};

const refresh = (cookie: string) => request(app).post('/api/auth/refresh-token').set('Cookie', cookie);

const changePassword = (accessToken: string, body: object) => request(app).post('/api/auth/change-password')
    .set('Authorization', `Bearer ${accessToken}`)
    .send(body);

const storedHash = async () => <string> (await (await usersCollection()).findOne({ username: 'player' }))!.password;

describe('change password', () => {
    beforeEach(async () => {
        await insertUser('player', { password: await bcrypt.hash(PASSWORD, 4) });
    });

    it('replaces the password with a bcrypt hash of the new one', async () => {
        const { accessToken } = await signIn();

        const res = await changePassword(accessToken, { currentPassword: PASSWORD, newPassword: NEW_PASSWORD });

        expect(res.status).toBe(204);
        const hash = await storedHash();
        expect(hash).toMatch(/^\$2[aby]\$10\$/);
        expect(await bcrypt.compare(NEW_PASSWORD, hash)).toBe(true);
        expect((await signInWith(NEW_PASSWORD)).status).toBe(200);
        expect((await signInWith(PASSWORD)).status).not.toBe(200);
    });

    it.each([
        ['wrong', { currentPassword: 'not-my-password', newPassword: NEW_PASSWORD }],
        ['missing', { newPassword: NEW_PASSWORD }],
    ])('returns 403 and changes nothing when the current password is %s', async (_, body) => {
        const { accessToken } = await signIn();
        const before = await storedHash();

        const res = await changePassword(accessToken, body);

        expect(res.status).toBe(403);
        expect(res.text).toBe('Current password is incorrect');
        expect(await storedHash()).toBe(before);
    });

    it.each([
        ['too short', { currentPassword: PASSWORD, newPassword: 'short12' }],
        ['missing', { currentPassword: PASSWORD }],
        ['not a string', { currentPassword: PASSWORD, newPassword: 123456789 }],
        ['the same as the current one', { currentPassword: PASSWORD, newPassword: PASSWORD }],
    ])('returns 400 and changes nothing when the new password is %s', async (_, body) => {
        const { accessToken } = await signIn();
        const before = await storedHash();

        expect((await changePassword(accessToken, body)).status).toBe(400);
        expect(await storedHash()).toBe(before);
    });

    it('requires an access token', async () => {
        const res = await request(app).post('/api/auth/change-password')
            .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });

        expect(res.status).toBe(403);
    });

    it('signs out other sessions and keeps the current one', async () => {
        const a = await signIn();
        const b = await signIn();

        const res = await changePassword(a.accessToken, { currentPassword: PASSWORD, newPassword: NEW_PASSWORD });

        expect(res.status).toBe(204);
        expect((await refresh(b.cookie)).status).toBe(401);
        expect((await refresh(a.cookie)).status).toBe(200);
    });
});
