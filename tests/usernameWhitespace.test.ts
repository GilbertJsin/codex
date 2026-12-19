import request from 'supertest';
import { buildApp, useTestDB, usersCollection } from './helpers';

useTestDB();

// Sign-up and Account Creation both trim the username and refuse a blank one.
// Its own file because the Sign-up rate limit allows 10 requests per test file.

describe('username whitespace', () => {
    const signUp = (username: unknown) => request(buildApp())
        .post('/api/auth/signup')
        .send({ username, password: 'hunter22', salt: '' });

    it('trims the username before storing it, as Account Creation does', async () => {
        expect((await signUp('  newbie  ')).status).toBe(201);

        expect(await (await usersCollection()).countDocuments({ username: 'newbie' })).toBe(1);
    });

    it.each(['', '   ', undefined, 42])('refuses the username %p with 400 and creates no user', async (username) => {
        const res = await signUp(username);

        expect(res.status).toBe(400);
        expect(res.text).toBe('Username is required');
        expect(await (await usersCollection()).countDocuments({})).toBe(0);
    });

    it('signs in with the name as typed at Sign-up, surrounding spaces included', async () => {
        await signUp('newbie ');

        const res = await request(buildApp())
            .post('/api/auth/signin')
            .send({ username: 'newbie ', password: 'hunter22', salt: '' });

        expect(res.status).toBe(200);
    });
});
