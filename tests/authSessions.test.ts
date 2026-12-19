import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { migrateRemoveRefreshToken } from '../src/db/Mongo';
import { buildApp, insertUser, useTestDB, usersCollection } from './helpers';

useTestDB();

const PASSWORD = 'hunter22';
const app = buildApp();

// Returns the refresh cookie as "name=value" for use in a Cookie header, plus the raw Set-Cookie line.
const cookieFrom = (res: request.Response) => {
    const setCookie = ((res.headers['set-cookie'] as unknown as string[] | undefined) ?? []).find(c => c.startsWith('_refresh_token='));
    return setCookie ? { header: setCookie.split(';')[0], raw: setCookie } : undefined;
};

const signIn = async () => {
    const res = await request(app).post('/api/auth/signin')
        .set('User-Agent', 'jest-device')
        .send({ username: 'player', password: PASSWORD, salt: '' });
    expect(res.status).toBe(200);
    return { accessToken: <string> res.body.accessToken, cookie: cookieFrom(res)!.header, res };
};

const refresh = (cookie: string) => request(app).post('/api/auth/refresh-token').set('Cookie', cookie);

describe('session-based auth', () => {
    beforeEach(async () => {
        await insertUser('player', { password: await bcrypt.hash(PASSWORD, 4) });
    });

    it('sets an httpOnly refresh cookie scoped to /api/auth and puts sid in the access token', async () => {
        const { accessToken, res } = await signIn();

        const raw = cookieFrom(res)!.raw;
        expect(raw).toMatch(/HttpOnly/i);
        expect(raw).toMatch(/SameSite=Lax/i);
        expect(raw).toMatch(/Path=\/api\/auth/);

        const decoded = <jwt.JwtPayload> jwt.verify(accessToken, process.env.JWT_SECRET!);
        expect(decoded.sid).toMatch(/^[0-9a-f]{24}$/);
        expect(decoded.user.username).toBe('player');
    });

    it('lets two devices refresh independently', async () => {
        const a = await signIn();
        const b = await signIn();

        expect((await refresh(a.cookie)).status).toBe(200);
        expect((await refresh(b.cookie)).status).toBe(200);
    });

    it('signing out one device leaves the other working', async () => {
        const a = await signIn();
        const b = await signIn();

        const out = await request(app).post('/api/auth/signout').set('Cookie', a.cookie);
        expect(out.status).toBe(200);
        expect(cookieFrom(out)!.raw).toMatch(/Path=\/api\/auth/);

        expect((await refresh(a.cookie)).status).toBe(401);
        expect((await refresh(b.cookie)).status).toBe(200);
    });

    it('signing out without a cookie still returns 200', async () => {
        expect((await request(app).post('/api/auth/signout')).status).toBe(200);
    });

    it('signout-all ends every session', async () => {
        const a = await signIn();
        const b = await signIn();

        const res = await request(app).post('/api/auth/signout-all').set('Authorization', `Bearer ${a.accessToken}`);
        expect(res.status).toBe(200);

        expect((await refresh(a.cookie)).status).toBe(401);
        expect((await refresh(b.cookie)).status).toBe(401);
    });

    it('signout-all requires an access token', async () => {
        expect((await request(app).post('/api/auth/signout-all')).status).toBe(403);
    });

    it('rotates the cookie on refresh and returns a working access token', async () => {
        const a = await signIn();

        const res = await refresh(a.cookie);

        expect(res.status).toBe(200);
        expect(cookieFrom(res)!.header).not.toBe(a.cookie);
        const decoded = <jwt.JwtPayload> jwt.verify(res.body.accessToken, process.env.JWT_SECRET!);
        expect(decoded.sid).toBeDefined();
    });

    it('returns an access token but no Set-Cookie for a refresh inside the grace window', async () => {
        const a = await signIn();
        const first = await refresh(a.cookie);
        expect(cookieFrom(first)).toBeDefined();

        const second = await refresh(a.cookie); // old cookie, e.g. a second tab

        expect(second.status).toBe(200);
        expect(second.body.accessToken).toEqual(expect.any(String));
        expect(second.headers['set-cookie']).toBeUndefined();
    });

    it('rejects a missing or unknown refresh cookie and clears it', async () => {
        expect((await request(app).post('/api/auth/refresh-token')).status).toBe(401);

        const res = await refresh('_refresh_token=bogus');
        expect(res.status).toBe(401);
        expect(cookieFrom(res)!.raw).toMatch(/Expires=Thu, 01 Jan 1970/);
    });

    it('returns 401 and revokes the session when the user no longer exists', async () => {
        const a = await signIn();
        await (await usersCollection()).deleteMany({});

        expect((await refresh(a.cookie)).status).toBe(401);
        expect((await refresh(a.cookie)).status).toBe(401);
    });
});

describe('sign-in username matching', () => {
    it('signs in with a username that differs only by case, keeping the name as stored', async () => {
        await insertUser('EvasiveJsin', { password: await bcrypt.hash(PASSWORD, 4) });

        const res = await request(app).post('/api/auth/signin')
            .send({ username: 'evasivejsin', password: PASSWORD, salt: '' });

        expect(res.status).toBe(200);
        const decoded = <jwt.JwtPayload> jwt.verify(res.body.accessToken, process.env.JWT_SECRET!);
        expect(decoded.user.username).toBe('EvasiveJsin');
    });
});

describe('COOKIE_SECURE', () => {
    beforeEach(async () => {
        await insertUser('player', { password: await bcrypt.hash(PASSWORD, 4) });
    });

    afterEach(() => {
        process.env.COOKIE_SECURE = '';
    });

    it('leaves Secure off the refresh cookie by default', async () => {
        const { res } = await signIn();

        expect(cookieFrom(res)!.raw).not.toMatch(/Secure/i);
    });

    it('marks the refresh cookie Secure when COOKIE_SECURE is true, keeping HttpOnly and SameSite=Lax', async () => {
        process.env.COOKIE_SECURE = 'true';

        const { res } = await signIn();

        const raw = cookieFrom(res)!.raw;
        expect(raw).toMatch(/; Secure/i);
        expect(raw).toMatch(/HttpOnly/i);
        expect(raw).toMatch(/SameSite=Lax/i);
    });

    it('clears the refresh cookie with the same Secure flag on sign-out', async () => {
        const { cookie } = await signIn();
        process.env.COOKIE_SECURE = 'true';

        const out = await request(app).post('/api/auth/signout').set('Cookie', cookie);

        const raw = cookieFrom(out)!.raw;
        expect(raw).toMatch(/Expires=Thu, 01 Jan 1970/);
        expect(raw).toMatch(/; Secure/i);
        expect(raw).toMatch(/HttpOnly/i);
        expect(raw).toMatch(/SameSite=Lax/i);
        expect(raw).toMatch(/Path=\/api\/auth/);
    });

    it('treats any value other than true as off', async () => {
        process.env.COOKIE_SECURE = 'false';

        const { res } = await signIn();

        expect(cookieFrom(res)!.raw).not.toMatch(/Secure/i);
    });
});

describe('migrateRemoveRefreshToken', () => {
    it('removes refresh_token from users that have it', async () => {
        await insertUser('legacy', { refresh_token: 'old-jwt' });
        await insertUser('clean');

        await migrateRemoveRefreshToken();

        const users = await (await usersCollection()).find({}).toArray();
        expect(users).toHaveLength(2);
        users.forEach(user => expect(user).not.toHaveProperty('refresh_token'));
    });
});
