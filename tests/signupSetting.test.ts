import request from 'supertest';
import { buildApp, insertUser, useTestDB, usersCollection } from './helpers';

useTestDB();

const app = buildApp();
const signUp = (username: string) => request(app).post('/api/auth/signup')
    .send({ username, password: 'hunter22', salt: '' });

afterEach(() => {
    process.env.ALLOW_SIGNUP = '';
});

describe('Sign-up setting', () => {
    it('refuses Sign-up with 403 by default once a User exists', async () => {
        await insertUser('EvasiveJsin', { isAdmin: true });

        const res = await signUp('newbie');

        expect(res.status).toBe(403);
        expect(await (await usersCollection()).countDocuments({ username: 'newbie' })).toBe(0);
    });

    it('allows Sign-up when ALLOW_SIGNUP is true, and the new User is not an Admin', async () => {
        process.env.ALLOW_SIGNUP = 'true';
        await insertUser('EvasiveJsin', { isAdmin: true });

        expect((await signUp('newbie')).status).toBe(201);
        const user = await (await usersCollection()).findOne({ username: 'newbie' });
        expect(user?.isAdmin).toBe(false);
    });

    it.each(['', 'false'])('opens Sign-up on an empty instance even when ALLOW_SIGNUP is "%s", and makes that first User the Admin', async (setting) => {
        process.env.ALLOW_SIGNUP = setting;

        expect((await signUp('first')).status).toBe(201);
        const first = await (await usersCollection()).findOne({ username: 'first' });
        expect(first?.isAdmin).toBe(true);

        expect((await signUp('second')).status).toBe(403);
    });

    it('makes only the first User the Admin when Sign-up is open', async () => {
        process.env.ALLOW_SIGNUP = 'true';

        await signUp('first');
        await signUp('second');

        const second = await (await usersCollection()).findOne({ username: 'second' });
        expect(second?.isAdmin).toBe(false);
    });
});

describe('GET /api/auth/config', () => {
    const config = () => request(app).get('/api/auth/config');

    it('reports signupOpen: false when Sign-up is closed', async () => {
        await insertUser('EvasiveJsin', { isAdmin: true });

        const res = await config();

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ signupOpen: false });
    });

    it('reports signupOpen: true when ALLOW_SIGNUP is true', async () => {
        process.env.ALLOW_SIGNUP = 'true';
        await insertUser('EvasiveJsin', { isAdmin: true });

        expect((await config()).body).toEqual({ signupOpen: true });
    });

    it('reports signupOpen: true on an empty instance', async () => {
        expect((await config()).body).toEqual({ signupOpen: true });
    });
});
