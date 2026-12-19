import request from 'supertest';
import { ObjectId } from 'mongodb';
import { buildApp, insertUser, makeToken, useTestDB, usersCollection } from './helpers';

useTestDB();

const TEMPORARY = 'temporary-pass';
const app = buildApp();

describe('POST /api/admin/users', () => {
    let adminID: ObjectId;
    let adminToken: string;

    beforeEach(async () => {
        adminID = await insertUser('EvasiveJsin', { isAdmin: true });
        adminToken = makeToken(adminID, 'EvasiveJsin');
    });

    const create = (body: object, token = adminToken) => request(app).post('/api/admin/users')
        .set('Authorization', `Bearer ${token}`)
        .send(body);

    const signIn = (username: string, password: string) => request(app).post('/api/auth/signin')
        .send({ username, password, salt: '' });

    it('creates a User who signs in with the Temporary Password and must change it', async () => {
        const res = await create({ username: 'newbie', temporaryPassword: TEMPORARY });

        expect(res.status).toBe(201);
        expect(res.body.user).toEqual(expect.objectContaining({
            username: 'newbie', isAdmin: false, mustChangePassword: true,
        }));
        expect(res.body.user).not.toHaveProperty('password');

        const signedIn = await signIn('newbie', TEMPORARY);
        expect(signedIn.status).toBe(200);
        expect(signedIn.body.mustChangePassword).toBe(true);

        const dashboard = await request(app).get('/api/dashboard').set('Authorization', `Bearer ${signedIn.body.accessToken}`);
        expect(dashboard.body).toEqual({ code: 'password_change_required' });
    });

    it('never makes the new User an Admin, even if asked', async () => {
        const res = await create({ username: 'newbie', temporaryPassword: TEMPORARY, isAdmin: true });

        expect(res.status).toBe(201);
        const user = await (await usersCollection()).findOne({ username: 'newbie' });
        expect(user?.isAdmin).toBe(false);
    });

    it('works while Sign-up is closed', async () => {
        process.env.ALLOW_SIGNUP = '';

        expect((await create({ username: 'newbie', temporaryPassword: TEMPORARY })).status).toBe(201);
    });

    it('lists the new User on the admin users screen', async () => {
        await create({ username: 'newbie', temporaryPassword: TEMPORARY });

        const list = await request(app).get('/api/admin/users').set('Authorization', `Bearer ${adminToken}`);
        expect(list.body.users).toEqual(expect.arrayContaining([
            expect.objectContaining({ username: 'newbie', isAdmin: false, mustChangePassword: true }),
        ]));
    });

    it('rejects a request with no token', async () => {
        const res = await request(app).post('/api/admin/users').send({ username: 'newbie', temporaryPassword: TEMPORARY });
        expect(res.status).toBe(403);
    });

    it('rejects a non-admin user and creates nobody', async () => {
        const playerID = await insertUser('player');

        const res = await create({ username: 'newbie', temporaryPassword: TEMPORARY }, makeToken(playerID, 'player'));

        expect(res.status).toBe(403);
        expect(await (await usersCollection()).countDocuments({ username: 'newbie' })).toBe(0);
    });

    it.each([
        ['short', { username: 'newbie', temporaryPassword: 'short12' }],
        ['missing', { username: 'newbie' }],
    ])('returns 400 and creates nobody when the Temporary Password is %s', async (_, body) => {
        const res = await create(body);

        expect(res.status).toBe(400);
        expect(res.text).toBe('Password must be at least 8 characters');
        expect(await (await usersCollection()).countDocuments({ username: 'newbie' })).toBe(0);
    });

    it.each([
        ['missing', {}],
        ['blank', { username: '   ' }],
        ['not a string', { username: 42 }],
    ])('returns 400 when the username is %s', async (_, body) => {
        const res = await create({ ...body, temporaryPassword: TEMPORARY });

        expect(res.status).toBe(400);
        expect(res.text).toBe('Username is required');
        expect(await (await usersCollection()).countDocuments()).toBe(1);
    });

    it('returns 409 when the username differs from an existing one only by case', async () => {
        const res = await create({ username: 'evasivejsin', temporaryPassword: TEMPORARY });

        expect(res.status).toBe(409);
        expect(await (await usersCollection()).countDocuments({ username: 'evasivejsin' })).toBe(0);
    });
});
