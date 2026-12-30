import { Blob } from 'buffer';
import { createApi, HttpResponse } from '../src/table/src/api';

const reply = (status: number, body: unknown = {}): HttpResponse => ({ status, json: async () => body });

// Stands in for Codex: refreshing hands out 'token-1', 'token-2'..., and only the latest one is accepted,
// until expireToken(). `refresh` overrides the refresh answer.
const fakeCodex = (options: { refresh?: () => HttpResponse, data?: () => HttpResponse } = {}) => {
    let issued = 0;
    let valid = '';
    const calls: string[] = [];
    return {
        calls,
        expireToken: () => { valid = ''; },
        fetch: async (url: string, init: { method: string, headers?: Record<string, string> }): Promise<HttpResponse> => {
            calls.push(`${init.method} ${url}`);
            if (url === '/api/auth/refresh-token') {
                if (options.refresh) return options.refresh();
                valid = `token-${++issued}`;
                return reply(200, { accessToken: valid, mustChangePassword: false });
            }
            const token = init.headers?.authorization;
            if (!token) return reply(403);
            if (token !== `Bearer ${valid}`) return reply(401);
            return options.data ? options.data() : reply(200, { name: 'Vault' });
        },
    };
};

const REFRESH = 'POST /api/auth/refresh-token';
const GET = 'GET /api/table/1';

describe('the table screens on the existing Session', () => {
    it('gets an access token from the refresh cookie on load, then the data', async () => {
        const codex = fakeCodex();

        expect(await createApi(codex.fetch).get('/api/table/1')).toEqual({ kind: 'ok', data: { name: 'Vault' } });
        expect(codex.calls).toEqual([REFRESH, GET]);
    });

    it('keeps using the access token while it is valid', async () => {
        const codex = fakeCodex();
        const api = createApi(codex.fetch);

        await api.get('/api/table/1');
        await api.get('/api/table/1');

        expect(codex.calls).toEqual([REFRESH, GET, GET]);
    });

    it('refreshes an expired access token and still gets the data', async () => {
        const codex = fakeCodex();
        const api = createApi(codex.fetch);
        await api.get('/api/table/1');
        codex.expireToken();

        expect(await api.get('/api/table/1')).toEqual({ kind: 'ok', data: { name: 'Vault' } });
        expect(codex.calls).toEqual([REFRESH, GET, GET, REFRESH, GET]);
    });

    it('refreshes once for requests made at the same time', async () => {
        const codex = fakeCodex();
        const api = createApi(codex.fetch);

        const results = await Promise.all([api.get('/api/table/1'), api.get('/api/table/1')]);

        expect(results.map(result => result.kind)).toEqual(['ok', 'ok']);
        expect(codex.calls.filter(call => call === REFRESH)).toHaveLength(1);
    });

    it('asks for sign-in when there is no Session', async () => {
        const codex = fakeCodex({ refresh: () => reply(401) });

        expect(await createApi(codex.fetch).get('/api/table/1')).toEqual({ kind: 'sign-in' });
        expect(codex.calls).toEqual([REFRESH]);
    });

    it('asks for sign-in, which has the forced Password Change, for a Temporary Password', async () => {
        const codex = fakeCodex({ refresh: () => reply(200, { accessToken: 'flagged', mustChangePassword: true }) });

        expect(await createApi(codex.fetch).get('/api/table/1')).toEqual({ kind: 'sign-in' });
        expect(codex.calls).toEqual([REFRESH]);
    });

    it('says not available when Codex does', async () => {
        const codex = fakeCodex({ data: () => reply(404, { code: 'not_available' }) });

        expect(await createApi(codex.fetch).get('/api/table/1')).toEqual({ kind: 'not-available' });
    });

    // sending the User to sign in would bounce them straight back, over and over
    it.each([
        ['the refresh fails on the server', { refresh: () => reply(403) }],
        ['the request fails on the server', { data: () => reply(500) }],
        ['a fresh access token is still refused', { data: () => reply(401) }],
    ])('reports an error, not a sign-in, when %s', async (_, options) => {
        expect(await createApi(fakeCodex(options).fetch).get('/api/table/1')).toEqual({ kind: 'error' });
    });

    it('reports an error when Codex cannot be reached', async () => {
        const unreachable = async () => { throw new TypeError('Failed to fetch'); };

        expect(await createApi(unreachable).get('/api/table/1')).toEqual({ kind: 'error' });
    });

    it('sends changes, with the body given', async () => {
        const requests: object[] = [];
        const api = createApi(async (url, init) => {
            if (url !== '/api/auth/refresh-token') requests.push({ url, ...init });
            return reply(200, { accessToken: 'token-1', name: 'Crypt' });
        });

        expect(await api.patch('/api/table/1/maps/2', { name: 'Crypt' })).toMatchObject({ kind: 'ok', data: { name: 'Crypt' } });
        expect(requests).toEqual([{
            url: '/api/table/1/maps/2', method: 'PATCH', body: '{"name":"Crypt"}',
            headers: { authorization: 'Bearer token-1', 'content-type': 'application/json' },
        }]);
    });

    it('sends a file again after refreshing an expired access token', async () => {
        const codex = fakeCodex({ data: () => reply(201, { id: '2' }) });
        const api = createApi(codex.fetch);
        await api.get('/api/table/1');
        codex.expireToken();

        expect(await api.upload('/api/table/1/maps', new Blob(['x']))).toEqual({ kind: 'ok', data: { id: '2' } });
        expect(codex.calls.slice(2)).toEqual(['POST /api/table/1/maps', REFRESH, 'POST /api/table/1/maps']);
    });

    it('takes an answer with no body, as deleting gives', async () => {
        const noBody = { status: 204, json: async () => { throw new SyntaxError('Unexpected end of JSON input'); } };

        expect(await createApi(fakeCodex({ data: () => noBody }).fetch).remove('/api/table/1/maps/2')).toEqual({ kind: 'ok', data: undefined });
    });

    it('passes on why Codex refused a request', async () => {
        const codex = fakeCodex({ data: () => reply(413, { code: 'too_large', maxBytes: 1048576 }) });

        expect(await createApi(codex.fetch).upload('/api/table/1/maps', new Blob(['x'])))
            .toEqual({ kind: 'refused', code: 'too_large', maxBytes: 1048576 });
    });
});
