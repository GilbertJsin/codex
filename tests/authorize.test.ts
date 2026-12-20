import bcrypt from 'bcrypt';
import request from 'supertest';
import { redeemAuthCode } from '../src/services/authCodes';
import { buildApp, insertUser, useTestDB, usersCollection, verifyAccessToken } from './helpers';

useTestDB();

const REDIRECT_URI = 'https://torchlit.test/auth/callback';
// RFC 7636 appendix B's example challenge.
const CODE_CHALLENGE = 'E9Melhoa2OwvFrEMTJguCQaoqRp2sEBrcWVLVKlUA6M';

const validParams = (): Record<string, string> => ({
    response_type: 'code',
    client_id: 'torchlit',
    redirect_uri: REDIRECT_URI,
    state: 'state-123',
    code_challenge: CODE_CHALLENGE,
    code_challenge_method: 'S256',
});

// The valid parameters with some replaced, or left out where the override is undefined.
const withParams = (override: Record<string, string | undefined>): Record<string, string> => {
    const params: Record<string, string | undefined> = { ...validParams(), ...override };
    return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined)) as Record<string, string>;
};

const authorize = (params: Record<string, string>, cookie?: string) => {
    const req = request(buildApp()).get('/api/auth/authorize').query(params);
    return cookie ? req.set('Cookie', cookie) : req;
};

describe('GET /api/auth/authorize, for a request that names the wrong client or redirect URI', () => {
    it.each([
        ['an unknown client_id', { client_id: 'not-torchlit' }],
        ['a missing client_id', { client_id: undefined }],
        ['an unlisted redirect_uri', { redirect_uri: 'https://evil.test/auth/callback' }],
        ['a redirect_uri that only starts like a listed one', { redirect_uri: `${REDIRECT_URI}/../x` }],
        ['a missing redirect_uri', { redirect_uri: undefined }],
    ])('shows an error page and never redirects, for %s', async (_, override) => {
        const res = await authorize(withParams(override));

        expect(res.status).toBe(400);
        expect(res.headers.location).toBeUndefined();
        expect(res.headers['content-type']).toMatch(/text\/html/);
    });
});

// The query parameters of a redirect to Torchlit's callback, or null if the response doesn't redirect there.
const callbackParams = (location: string | undefined) => {
    if (!location) return null;
    const url = new URL(location);
    if (`${url.origin}${url.pathname}` !== REDIRECT_URI) return null;
    return Object.fromEntries(url.searchParams);
};

describe('GET /api/auth/authorize, for an otherwise invalid request', () => {
    it.each([
        ['a missing response_type', { response_type: undefined }],
        ['response_type token', { response_type: 'token' }],
        ['a missing code_challenge', { code_challenge: undefined }],
        ['a code_challenge too short to be a S256 one', { code_challenge: 'abc' }],
        ['a code_challenge with characters PKCE does not allow', { code_challenge: `${CODE_CHALLENGE.slice(0, -1)}/` }],
        ['a missing code_challenge_method', { code_challenge_method: undefined }],
        ['code_challenge_method plain', { code_challenge_method: 'plain' }],
    ])('redirects back with invalid_request and the state, for %s', async (_, override) => {
        const res = await authorize(withParams(override));

        expect(res.status).toBe(302);
        expect(callbackParams(res.headers.location)).toEqual({ error: 'invalid_request', state: 'state-123' });
    });

    it('redirects back with invalid_request and no state, for a missing state', async () => {
        const res = await authorize(withParams({ state: undefined }));

        expect(res.status).toBe(302);
        expect(callbackParams(res.headers.location)).toEqual({ error: 'invalid_request' });
    });

    it('redirects back with invalid_request, for a parameter given twice', async () => {
        const res = await request(buildApp()).get(
            `/api/auth/authorize?${new URLSearchParams(validParams())}&code_challenge_method=plain`);

        expect(res.status).toBe(302);
        expect(callbackParams(res.headers.location)).toEqual({ error: 'invalid_request', state: 'state-123' });
    });
});

// Where a redirect to Codex's sign-in page says to return to, or null if the response doesn't redirect there.
const signInReturnPath = (location: string | undefined) => {
    const prefix = '/#/auth?';
    if (!location?.startsWith(prefix)) return null;
    return new URLSearchParams(location.slice(prefix.length)).get('return');
};

describe('GET /api/auth/authorize, for a browser not signed in to Codex', () => {
    const authorizePath = `/api/auth/authorize?${new URLSearchParams(validParams())}`;

    it('sends it to the sign-in page, to come back to the same request', async () => {
        const res = await request(buildApp()).get(authorizePath);

        expect(res.status).toBe(302);
        expect(signInReturnPath(res.headers.location)).toBe(authorizePath);
    });

    it('does the same for a refresh cookie that names no Session', async () => {
        const res = await request(buildApp()).get(authorizePath).set('Cookie', '_refresh_token=not-a-session');

        expect(res.status).toBe(302);
        expect(signInReturnPath(res.headers.location)).toBe(authorizePath);
    });
});

const PASSWORD = 'hunter22';

// Signs in to Codex on this "device": its refresh cookie, and the Session (sid) it holds.
const signIn = async () => {
    const res = await request(buildApp()).post('/api/auth/signin').send({ username: 'player', password: PASSWORD, salt: '' });
    expect(res.status).toBe(200);
    const setCookie = (res.headers['set-cookie'] as unknown as string[]).find(c => c.startsWith('_refresh_token='))!;
    return { cookie: setCookie.split(';')[0], sid: <string> verifyAccessToken(res.body.accessToken).sid };
};

describe('GET /api/auth/authorize, for a browser signed in to Codex', () => {
    let userId: string;

    beforeEach(async () => {
        userId = (await insertUser('player', { password: await bcrypt.hash(PASSWORD, 4) })).toString();
    });

    it('redirects straight back with a one-time code and the state', async () => {
        const { cookie } = await signIn();

        const res = await authorize(validParams(), cookie);

        expect(res.status).toBe(302);
        const params = callbackParams(res.headers.location);
        expect(params).toEqual({ code: expect.any(String), state: 'state-123' });
    });

    it('issues a code that joins the existing Session, bound to the PKCE challenge and redirect URI', async () => {
        const { cookie, sid } = await signIn();

        const res = await authorize(validParams(), cookie);
        const redeemed = await redeemAuthCode(callbackParams(res.headers.location)!.code);

        expect(redeemed).toEqual({
            sessionId: expect.anything(),
            userId: expect.anything(),
            clientId: 'torchlit',
            redirectUri: REDIRECT_URI,
            codeChallenge: CODE_CHALLENGE,
        });
        expect(redeemed!.sessionId.toString()).toBe(sid);
        expect(redeemed!.userId.toString()).toBe(userId);
    });

    it('leaves the refresh cookie alone', async () => {
        const { cookie } = await signIn();

        const res = await authorize(validParams(), cookie);

        expect(res.headers['set-cookie']).toBeUndefined();
        const refreshed = await request(buildApp()).post('/api/auth/refresh-token').set('Cookie', cookie);
        expect(refreshed.status).toBe(200);
    });

    it('also counts a cookie just rotated away by another tab, inside the grace window', async () => {
        const { cookie, sid } = await signIn();
        await request(buildApp()).post('/api/auth/refresh-token').set('Cookie', cookie);

        const res = await authorize(validParams(), cookie);
        const redeemed = await redeemAuthCode(callbackParams(res.headers.location)!.code);

        expect(redeemed!.sessionId.toString()).toBe(sid);
    });

    it('sends a User with a Temporary Password to the sign-in page, for the Password Change, with no code', async () => {
        const { cookie } = await signIn();
        await (await usersCollection()).updateOne({ username: 'player' }, { $set: { mustChangePassword: true } });

        const res = await authorize(validParams(), cookie);

        expect(res.status).toBe(302);
        expect(signInReturnPath(res.headers.location)).toMatch(/^\/api\/auth\/authorize\?/);
    });

    it('sends the browser to the sign-in page once the Session has ended', async () => {
        const { cookie } = await signIn();
        await request(buildApp()).post('/api/auth/signout').set('Cookie', cookie);

        const res = await authorize(validParams(), cookie);

        expect(signInReturnPath(res.headers.location)).toMatch(/^\/api\/auth\/authorize\?/);
    });

    it('sends the browser to the sign-in page if its User no longer exists', async () => {
        const { cookie } = await signIn();
        await (await usersCollection()).deleteMany({});

        const res = await authorize(validParams(), cookie);

        expect(signInReturnPath(res.headers.location)).toMatch(/^\/api\/auth\/authorize\?/);
    });
});

describe('redeemAuthCode', () => {
    beforeEach(async () => {
        await insertUser('player', { password: await bcrypt.hash(PASSWORD, 4) });
    });

    const issueCode = async () => {
        const { cookie } = await signIn();
        const res = await authorize(validParams(), cookie);
        return callbackParams(res.headers.location)!.code;
    };

    // Runs fn with only the clock (Date) moved forward, so the database driver's own timers keep working.
    const secondsLater = async <T>(seconds: number, fn: () => Promise<T>): Promise<T> => {
        const now = Date.now();
        jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'clearTimeout',
            'clearInterval', 'clearImmediate', 'queueMicrotask', 'hrtime', 'performance'] });
        try {
            jest.setSystemTime(now + seconds * 1000);
            return await fn();
        } finally {
            jest.useRealTimers();
        }
    };

    it('redeems a code only once', async () => {
        const code = await issueCode();

        expect(await redeemAuthCode(code)).not.toBeNull();
        expect(await redeemAuthCode(code)).toBeNull();
    });

    it('refuses a code that was never issued', async () => {
        await issueCode();

        expect(await redeemAuthCode('made-up-code')).toBeNull();
    });

    it('refuses a code after about 60 seconds', async () => {
        const code = await issueCode();
        expect(await secondsLater(61, () => redeemAuthCode(code))).toBeNull();
    });

    it('still redeems a code within its 60 seconds', async () => {
        const code = await issueCode();
        expect(await secondsLater(50, () => redeemAuthCode(code))).not.toBeNull();
    });
});
