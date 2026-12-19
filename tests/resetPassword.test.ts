import bcrypt from 'bcrypt';
import request from 'supertest';
import { ObjectId } from 'mongodb';
import { buildApp, insertUser, makeToken, useTestDB, usersCollection } from './helpers';

useTestDB();

const PASSWORD = 'hunter22';
const TEMPORARY = 'temporary-pass';
const NEW_PASSWORD = 'correct-horse';
const app = buildApp();

const signInWith = (password: string) => request(app).post('/api/auth/signin')
    .set('User-Agent', 'jest-device')
    .send({ username: 'player', password, salt: '' });

const cookieFrom = (res: request.Response) =>
    (res.headers['set-cookie'] as unknown as string[]).find(c => c.startsWith('_refresh_token='))!.split(';')[0];

const refresh = (cookie: string) => request(app).post('/api/auth/refresh-token').set('Cookie', cookie);

describe('POST /api/admin/users/:id/reset-password', () => {
    let adminID: ObjectId;
    let playerID: ObjectId;
    let adminToken: string;

    beforeEach(async () => {
        adminID = await insertUser('EvasiveJsin', { isAdmin: true });
        playerID = await insertUser('player', { password: await bcrypt.hash(PASSWORD, 4) });
        adminToken = makeToken(adminID, 'EvasiveJsin');
    });

    const reset = (id: ObjectId | string, body: object = { temporaryPassword: TEMPORARY }) =>
        request(app).post(`/api/admin/users/${id}/reset-password`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send(body);

    const stored = async () => (await (await usersCollection()).findOne({ _id: playerID }))!;

    it('rejects a request with no token', async () => {
        const res = await request(app).post(`/api/admin/users/${playerID}/reset-password`)
            .send({ temporaryPassword: TEMPORARY });
        expect(res.status).toBe(403);
    });

    it('rejects a non-admin user', async () => {
        const res = await request(app).post(`/api/admin/users/${adminID}/reset-password`)
            .set('Authorization', `Bearer ${makeToken(playerID, 'player')}`)
            .send({ temporaryPassword: TEMPORARY });
        expect(res.status).toBe(403);
    });

    it('returns 400 for a bad id', async () => {
        expect((await reset('not-an-id')).status).toBe(400);
    });

    it('returns 400 for the admin\'s own id', async () => {
        const res = await reset(adminID);
        expect(res.status).toBe(400);
        expect(res.text).toBe('Use Change password for your own account.');
    });

    it('lets an Admin reset another Admin', async () => {
        const otherAdminID = await insertUser('OtherAdmin', { isAdmin: true, password: await bcrypt.hash(PASSWORD, 4) });

        expect((await reset(otherAdminID)).status).toBe(204);

        const other = (await (await usersCollection()).findOne({ _id: otherAdminID }))!;
        expect(other.mustChangePassword).toBe(true);
        expect(await bcrypt.compare(TEMPORARY, other.password)).toBe(true);
    });

    it('returns 404 for an unknown user', async () => {
        expect((await reset(new ObjectId())).status).toBe(404);
    });

    it.each([
        ['short', { temporaryPassword: 'short12' }],
        ['missing', {}],
    ])('returns 400 and changes nothing when the temporary password is %s', async (_, body) => {
        const before = await stored();

        const res = await reset(playerID, body);

        expect(res.status).toBe(400);
        expect(res.text).toBe('Password must be at least 8 characters');
        expect(await stored()).toEqual(before);
    });

    it('replaces the password and flags the user to change it', async () => {
        const res = await reset(playerID);

        expect(res.status).toBe(204);
        expect((await stored()).password).toMatch(/^\$2[aby]\$10\$/);
        expect((await signInWith(PASSWORD)).status).toBe(403);
        const signedIn = await signInWith(TEMPORARY);
        expect(signedIn.status).toBe(200);
        expect(signedIn.body.mustChangePassword).toBe(true);
        expect((await refresh(cookieFrom(signedIn))).body.mustChangePassword).toBe(true);

        const list = await request(app).get('/api/admin/users').set('Authorization', `Bearer ${adminToken}`);
        expect(list.body.users).toEqual(expect.arrayContaining([
            expect.objectContaining({ username: 'player', mustChangePassword: true }),
            expect.objectContaining({ username: 'EvasiveJsin', mustChangePassword: false }),
        ]));
    });

    it('revokes all of the user\'s existing sessions', async () => {
        const first = cookieFrom(await signInWith(PASSWORD));
        const second = cookieFrom(await signInWith(PASSWORD));

        expect((await reset(playerID)).status).toBe(204);

        expect((await refresh(first)).status).toBe(401);
        expect((await refresh(second)).status).toBe(401);
    });

    it('clears the flag once the user changes their password', async () => {
        await reset(playerID);
        const { body } = await signInWith(TEMPORARY);

        const res = await request(app).post('/api/auth/change-password')
            .set('Authorization', `Bearer ${body.accessToken}`)
            .send({ currentPassword: TEMPORARY, newPassword: NEW_PASSWORD });

        expect(res.status).toBe(204);
        expect(await stored()).not.toHaveProperty('mustChangePassword');
        expect((await signInWith(NEW_PASSWORD)).body.mustChangePassword).toBe(false);
    });
});

describe('while a password change is required', () => {
    let playerID: ObjectId;

    beforeEach(async () => {
        const adminID = await insertUser('EvasiveJsin', { isAdmin: true });
        playerID = await insertUser('player', { password: await bcrypt.hash(PASSWORD, 4) });
        await request(app).post(`/api/admin/users/${playerID}/reset-password`)
            .set('Authorization', `Bearer ${makeToken(adminID, 'EvasiveJsin')}`)
            .send({ temporaryPassword: TEMPORARY });
    });

    const dashboard = (token: string) => request(app).get('/api/dashboard').set('Authorization', `Bearer ${token}`);

    it('blocks other authenticated endpoints with a recognisable 403', async () => {
        const { body } = await signInWith(TEMPORARY);

        const res = await dashboard(body.accessToken);

        expect(res.status).toBe(403);
        expect(res.body).toEqual({ code: 'password_change_required' });
    });

    it('still blocks after a refresh, since the flag is still set', async () => {
        const signedIn = await signInWith(TEMPORARY);
        const refreshed = await refresh(cookieFrom(signedIn));

        expect((await dashboard(refreshed.body.accessToken)).body).toEqual({ code: 'password_change_required' });
    });

    it('still allows ending every Session', async () => {
        const signedIn = await signInWith(TEMPORARY);

        const res = await request(app).post('/api/auth/signout-all').set('Authorization', `Bearer ${signedIn.body.accessToken}`);

        expect(res.status).toBe(200);
        expect((await refresh(cookieFrom(signedIn))).status).toBe(401);
    });

    it('lets change-password through to its own checks', async () => {
        const { body } = await signInWith(TEMPORARY);

        const res = await request(app).post('/api/auth/change-password')
            .set('Authorization', `Bearer ${body.accessToken}`)
            .send({ currentPassword: 'wrong-temporary', newPassword: NEW_PASSWORD });

        expect(res.status).toBe(400);
        expect(res.text).toBe('Current password is incorrect');
    });

    it('lifts the block once the password is changed and the token refreshed', async () => {
        const signedIn = await signInWith(TEMPORARY);
        const changed = await request(app).post('/api/auth/change-password')
            .set('Authorization', `Bearer ${signedIn.body.accessToken}`)
            .send({ currentPassword: TEMPORARY, newPassword: NEW_PASSWORD });
        expect(changed.status).toBe(204);

        const refreshed = await refresh(cookieFrom(signedIn));

        expect(refreshed.body.mustChangePassword).toBe(false);
        expect((await dashboard(refreshed.body.accessToken)).status).toBe(200);
    });
});
