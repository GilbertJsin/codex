// Helpers for tests of POST /api/auth/token: Torchlit's side of a Torchlit Sign-in.
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { buildApp, verifyAccessToken } from './helpers';
import { signingKeys } from '../src/util/signingKeys';

export const REDIRECT_URI = 'https://torchlit.test/auth/callback';
// RFC 7636 appendix B's example verifier and its S256 challenge.
export const CODE_VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
export const CODE_CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
export const BASIC = `Basic ${Buffer.from('torchlit:torchlit-test-secret-at-least-32-characters').toString('base64')}`;
export const PASSWORD = 'hunter22';

// Verifies a Torchlit access token the way Torchlit would.
export const verifyTorchlitToken = (token: string) =>
    <jwt.JwtPayload> jwt.verify(token, signingKeys().current.publicKey, { algorithms: ['RS256'], issuer: 'https://codex.test', audience: 'torchlit' });

// Signs in to Codex on this "device": its refresh cookie, and the Session (sid) it holds.
export const signIn = async () => {
    const res = await request(buildApp()).post('/api/auth/signin').send({ username: 'player', password: PASSWORD, salt: '' });
    expect(res.status).toBe(200);
    const setCookie = (res.headers['set-cookie'] as unknown as string[]).find(c => c.startsWith('_refresh_token='))!;
    return { cookie: setCookie.split(';')[0], sid: <string> verifyAccessToken(res.body.accessToken).sid, accessToken: <string> res.body.accessToken };
};

// A one-time code from /api/auth/authorize for the device holding this cookie.
export const issueCode = async (cookie: string) => {
    const res = await request(buildApp()).get('/api/auth/authorize').query({
        response_type: 'code', client_id: 'torchlit', redirect_uri: REDIRECT_URI, state: 's',
        code_challenge: CODE_CHALLENGE, code_challenge_method: 'S256',
    }).set('Cookie', cookie);
    return <string> new URL(res.headers.location).searchParams.get('code');
};

export const token = (form: Record<string, string>, authorization: string | null = BASIC) => {
    const req = request(buildApp()).post('/api/auth/token').type('form').send(form);
    return authorization ? req.set('Authorization', authorization) : req;
};

export const exchange = (code: string, override: Record<string, string> = {}) =>
    token({ grant_type: 'authorization_code', code, code_verifier: CODE_VERIFIER, redirect_uri: REDIRECT_URI, ...override });


export const refresh = (refreshToken: string) => token({ grant_type: 'refresh_token', refresh_token: refreshToken });

// A full Torchlit Sign-in on a device signed in to Codex: the Codex cookie, the Session, and Torchlit's tokens.
export const signInToTorchlit = async () => {
    const codex = await signIn();
    const res = await exchange(await issueCode(codex.cookie));
    expect(res.status).toBe(200);
    return { ...codex, refreshToken: <string> res.body.refresh_token };
};

// Runs fn with only the clock (Date) moved forward, so the database driver's own timers keep working.
export const secondsLater = async <T>(seconds: number, fn: () => Promise<T>): Promise<T> => {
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
