// Requests to Codex's API on the device's existing Session, kept free of React and the browser so it can be tested.
// The access token lives only in this closure: it comes from the refresh cookie, which scripts can't read.

export interface HttpResponse {
    status: number;
    json: () => Promise<unknown>;
}

// What this needs of a File or Blob, which only the browser's fetch looks into.
export interface FileBody {
    size: number;
    type: string;
}

export interface ApiRequest {
    method: string;
    headers?: Record<string, string>;
    body?: string | FileBody;
}

export type Fetch = (url: string, init: ApiRequest) => Promise<HttpResponse>;

export type Result<T> =
    | { kind: 'ok', data: T }
    // no Session, or a Temporary Password: the sign-in page handles both
    | { kind: 'sign-in' }
    | { kind: 'not-available' }
    // Codex understood the request and says why not; too_large comes with the limit
    | { kind: 'refused', code: string, maxBytes?: number }
    | { kind: 'error' };

export type Refreshed = 'refreshed' | 'sign-in' | 'error';

export const createApi = (fetch: Fetch) => {
    let accessToken: string | null = null;
    let refreshing: Promise<Refreshed> | null = null;

    const requestToken = async (): Promise<Refreshed> => {
        const response = await fetch('/api/auth/refresh-token', { method: 'POST' });
        // only a 401 means there is no Session; anything else is Codex failing
        if (response.status === 401) return 'sign-in';
        if (response.status !== 200) return 'error';

        const body = await response.json() as { accessToken: string, mustChangePassword: boolean };
        if (body.mustChangePassword) return 'sign-in';
        accessToken = body.accessToken;
        return 'refreshed';
    };

    // requests that need a token at the same time share one refresh
    const refresh = (): Promise<Refreshed> => {
        refreshing ??= requestToken().finally(() => { refreshing = null; });
        return refreshing;
    };

    const request = async <T>(url: string, init: ApiRequest): Promise<Result<T>> => {
        const send = () => fetch(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${accessToken}` } });

        try {
            let justRefreshed = false;
            if (accessToken === null) {
                const refreshed = await refresh();
                if (refreshed !== 'refreshed') return { kind: refreshed };
                justRefreshed = true;
            }

            let response = await send();
            if (response.status === 401 && !justRefreshed) {
                const refreshed = await refresh();
                if (refreshed !== 'refreshed') return { kind: refreshed };
                response = await send();
            }

            if (response.status === 204) return { kind: 'ok', data: undefined as unknown as T };
            if (response.status === 200 || response.status === 201) return { kind: 'ok', data: await response.json() as T };
            if (response.status === 404) return { kind: 'not-available' };
            if ([400, 413, 415].includes(response.status)) {
                const { code, maxBytes } = await response.json() as { code: string, maxBytes?: number };
                return { kind: 'refused', code, maxBytes };
            }
            return { kind: 'error' };
        }
        catch {
            return { kind: 'error' };
        }
    };

    return {
        // for the live connection, which sends the token current at each connect
        accessToken: () => accessToken,
        refresh: () => refresh().catch((): Refreshed => 'error'),
        get: <T>(url: string) => request<T>(url, { method: 'GET' }),
        patch: <T>(url: string, body: object) =>
            request<T>(url, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
        // the file itself is the body, whatever it is: Codex goes by its contents
        upload: <T>(url: string, file: FileBody) =>
            request<T>(url, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file }),
        remove: (url: string) => request<undefined>(url, { method: 'DELETE' }),
    };
};

export type Api = ReturnType<typeof createApi>;
