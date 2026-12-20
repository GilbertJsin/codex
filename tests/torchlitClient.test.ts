import { authenticateClient, isRegisteredRedirectUri, resetTorchlitClient, torchlitClient } from '../src/util/torchlitClient';

const VARS = ['TORCHLIT_CLIENT_ID', 'TORCHLIT_CLIENT_SECRET', 'TORCHLIT_REDIRECT_URIS'] as const;
type Config = Partial<Record<typeof VARS[number], string>>;

// Runs fn with exactly these Torchlit variables set, then puts tests/env.ts's values back.
const withConfig = (config: Config, fn: () => void) => {
    const saved = VARS.map((name) => process.env[name]);
    VARS.forEach((name) => {
        if (config[name] === undefined) delete process.env[name]; else process.env[name] = config[name];
    });
    resetTorchlitClient();
    try { fn(); } finally {
        VARS.forEach((name, i) => { if (saved[i] === undefined) delete process.env[name]; else process.env[name] = saved[i]; });
        resetTorchlitClient();
    }
};

const FULL: Config = {
    TORCHLIT_CLIENT_ID: 'torchlit',
    TORCHLIT_CLIENT_SECRET: 's3cret',
    TORCHLIT_REDIRECT_URIS: 'https://torchlit.example.org/callback',
};

describe('Torchlit client configuration', () => {
    it('is the one registered client when all three variables are set', () => {
        withConfig(FULL, () => expect(torchlitClient()).toEqual({
            clientId: 'torchlit',
            clientSecret: 's3cret',
            redirectUris: ['https://torchlit.example.org/callback'],
        }));
    });

    it('is off, with no client at all, when none of the variables is set', () => {
        withConfig({}, () => expect(torchlitClient()).toBeNull());
        withConfig({ TORCHLIT_CLIENT_ID: '', TORCHLIT_CLIENT_SECRET: '', TORCHLIT_REDIRECT_URIS: '' }, () => expect(torchlitClient()).toBeNull());
    });

    it.each([
        ['TORCHLIT_CLIENT_ID is missing', { ...FULL, TORCHLIT_CLIENT_ID: undefined }, 'TORCHLIT_CLIENT_ID is not set'],
        ['TORCHLIT_CLIENT_SECRET is missing', { ...FULL, TORCHLIT_CLIENT_SECRET: '' }, 'TORCHLIT_CLIENT_SECRET is not set'],
        ['TORCHLIT_REDIRECT_URIS is missing', { ...FULL, TORCHLIT_REDIRECT_URIS: undefined }, 'TORCHLIT_REDIRECT_URIS is not set'],
        ['a redirect URI is not a URL', { ...FULL, TORCHLIT_REDIRECT_URIS: 'torchlit/callback' }, 'TORCHLIT_REDIRECT_URIS has an invalid URI: torchlit/callback'],
        ['a redirect URI is not http or https', { ...FULL, TORCHLIT_REDIRECT_URIS: 'javascript:alert(1)' }, 'TORCHLIT_REDIRECT_URIS has an invalid URI: javascript:alert(1)'],
        ['a redirect URI has a fragment', { ...FULL, TORCHLIT_REDIRECT_URIS: 'https://torchlit.example.org/cb#x' }, 'TORCHLIT_REDIRECT_URIS has an invalid URI: https://torchlit.example.org/cb#x'],
        ['the list has an empty entry', { ...FULL, TORCHLIT_REDIRECT_URIS: 'https://torchlit.example.org/cb,,' }, 'TORCHLIT_REDIRECT_URIS has an empty entry'],
    ])('refuses the configuration when %s', (_, config, message) => {
        withConfig(config, () => expect(() => torchlitClient()).toThrow(message));
    });

    it('takes several comma-separated redirect URIs, ignoring spaces around them', () => {
        withConfig({ ...FULL, TORCHLIT_REDIRECT_URIS: ' https://torchlit.example.org/callback , http://192.168.1.20:5173/callback ' }, () =>
            expect(torchlitClient()!.redirectUris).toEqual(['https://torchlit.example.org/callback', 'http://192.168.1.20:5173/callback']));
    });

    it('is read once, as Codex started with it', () => {
        withConfig(FULL, () => {
            torchlitClient();
            process.env.TORCHLIT_CLIENT_SECRET = 'changed';

            expect(torchlitClient()!.clientSecret).toBe('s3cret');
        });
    });
});

describe('redirect URI matching', () => {
    const config = { ...FULL, TORCHLIT_REDIRECT_URIS: 'https://torchlit.example.org/callback,http://192.168.1.20:5173/callback' };

    it('accepts each registered redirect URI exactly as written', () => {
        withConfig(config, () => {
            expect(isRegisteredRedirectUri('https://torchlit.example.org/callback')).toBe(true);
            expect(isRegisteredRedirectUri('http://192.168.1.20:5173/callback')).toBe(true);
        });
    });

    it.each([
        ['a longer path', 'https://torchlit.example.org/callback/evil'],
        ['a trailing slash', 'https://torchlit.example.org/callback/'],
        ['an added query', 'https://torchlit.example.org/callback?x=1'],
        ['a prefix of it', 'https://torchlit.example.org/call'],
        ['a different host sharing the prefix', 'https://torchlit.example.org.evil.test/callback'],
        ['a different scheme', 'http://torchlit.example.org/callback'],
        ['different case', 'https://torchlit.example.org/Callback'],
        ['an empty string', ''],
        ['a non-string', ['https://torchlit.example.org/callback']],
    ])('refuses %s', (_, uri) => {
        withConfig(config, () => expect(isRegisteredRedirectUri(uri)).toBe(false));
    });

    it('refuses every URI when Torchlit Sign-in is off', () => {
        withConfig({}, () => expect(isRegisteredRedirectUri('https://torchlit.example.org/callback')).toBe(false));
    });
});

describe('client authentication', () => {
    const basic = (id: string, secret: string) => `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`;
    const viaBasic = (authorization: string, body: object = {}) => ({ headers: { authorization }, body });
    const viaBody = (body: object) => ({ headers: {}, body });

    it('accepts Torchlit\'s id and secret as HTTP Basic', () => {
        withConfig(FULL, () => expect(authenticateClient(viaBasic(basic('torchlit', 's3cret')))).toBe(true));
    });

    it('accepts Torchlit\'s id and secret as client_id and client_secret body parameters', () => {
        withConfig(FULL, () => expect(authenticateClient(viaBody({ client_id: 'torchlit', client_secret: 's3cret' }))).toBe(true));
    });

    it('decodes form-encoded HTTP Basic credentials (RFC 6749 section 2.3.1)', () => {
        withConfig({ ...FULL, TORCHLIT_CLIENT_SECRET: 'a:b c%' }, () =>
            expect(authenticateClient(viaBasic(basic('torchlit', 'a%3Ab+c%25')))).toBe(true));
    });

    it.each([
        ['a wrong secret over Basic', viaBasic(basic('torchlit', 'wrong'))],
        ['a wrong secret in the body', viaBody({ client_id: 'torchlit', client_secret: 'wrong' })],
        ['a longer secret', viaBody({ client_id: 'torchlit', client_secret: 's3cretX' })],
        ['a wrong client id', viaBody({ client_id: 'other', client_secret: 's3cret' })],
        ['no secret', viaBody({ client_id: 'torchlit' })],
        ['no credentials at all', viaBody({})],
        ['a non-string secret', viaBody({ client_id: 'torchlit', client_secret: ['s3cret'] })],
        ['a non-Basic authorization header', viaBasic('Bearer s3cret')],
        ['malformed Basic credentials', viaBasic('Basic !!!')],
        ['both Basic and body credentials', viaBasic(basic('torchlit', 's3cret'), { client_id: 'torchlit', client_secret: 's3cret' })],
    ])('refuses %s', (_, req) => {
        withConfig(FULL, () => expect(authenticateClient(req)).toBe(false));
    });

    it('refuses every client when Torchlit Sign-in is off', () => {
        withConfig({}, () => expect(authenticateClient(viaBody({ client_id: 'torchlit', client_secret: 's3cret' }))).toBe(false));
    });
});
