// The axios response interceptor's error path, kept free of axios and Svelte so it can be tested.
// The server answers 401 for an invalid or expired access token and 403 when none was sent;
// either way one refresh and one retry may recover the request.

export interface AuthErrorConfig {
    headers?: Record<string, string>;
    sent?: boolean;
    [key: string]: unknown;
}

export interface AuthError {
    config?: AuthErrorConfig;
    response?: { status?: number, data?: any };
}

export interface AuthErrorDeps<T> {
    refresh: () => Promise<boolean>;
    accessToken: () => string | undefined;
    retry: (config: AuthErrorConfig) => Promise<T>;
    onPasswordChangeRequired: () => void;
}

const REFRESHABLE_STATUSES = new Set([401, 403]);

export const createAuthErrorHandler = <T>(deps: AuthErrorDeps<T>) => async (error: AuthError): Promise<T> => {
    const config = error?.config;

    // not an expired token: a refresh would return the same claim, so open the forced dialog instead
    if (error?.response?.data?.code === 'password_change_required') {
        deps.onPasswordChangeRequired();
        return Promise.reject(error);
    }

    if (config && REFRESHABLE_STATUSES.has(error?.response?.status ?? 0) && !config.sent) {
        config.sent = true;

        if (await deps.refresh()) {
            config.headers = { ...config.headers, authorization: `Bearer ${deps.accessToken()}` };
        }

        return deps.retry(config);
    }
    return Promise.reject(error);
};
