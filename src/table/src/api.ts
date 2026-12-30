// Requests to Codex's API on the device's existing Session, kept free of React and the browser so it can be tested.
// The access token lives only in this closure: it comes from the refresh cookie, which scripts can't read.

export interface HttpResponse {
    status: number;
    json: () => Promise<unknown>;
}

export type Fetch = (url: string, init: { method: string, headers?: Record<string, string> }) => Promise<HttpResponse>;

export type Result<T> =
    | { kind: 'ok', data: T }
    // no Session, or a Temporary Password: the sign-in page handles both
    | { kind: 'sign-in' }
    | { kind: 'not-available' }
    | { kind: 'error' };

type Refreshed = 'refreshed' | 'sign-in' | 'error';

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

    const send = (url: string) =>
        fetch(url, { method: 'GET', headers: { authorization: `Bearer ${accessToken}` } });

    const get = async <T>(url: string): Promise<Result<T>> => {
        try {
            let justRefreshed = false;
            if (accessToken === null) {
                const refreshed = await refresh();
                if (refreshed !== 'refreshed') return { kind: refreshed };
                justRefreshed = true;
            }

            let response = await send(url);
            if (response.status === 401 && !justRefreshed) {
                const refreshed = await refresh();
                if (refreshed !== 'refreshed') return { kind: refreshed };
                response = await send(url);
            }

            if (response.status === 200) return { kind: 'ok', data: await response.json() as T };
            if (response.status === 404) return { kind: 'not-available' };
            return { kind: 'error' };
        }
        catch {
            return { kind: 'error' };
        }
    };

    return { get };
};
