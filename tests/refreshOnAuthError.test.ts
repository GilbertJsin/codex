import { createAuthErrorHandler } from '../src/client/src/refreshOnAuthError';

// Shaped like the AxiosError the client's response interceptor receives.
const authError = (status: number, data: unknown = 'Invalid token') => ({
    config: { url: '/api/dashboard', headers: { authorization: 'Bearer stale' } as Record<string, string> },
    response: { status, data },
});

const setUp = (refreshed = true) => {
    let token = 'stale';
    const deps = {
        refresh: jest.fn(async () => { if (refreshed) token = 'fresh'; return refreshed; }),
        accessToken: () => token,
        retry: jest.fn(async (config: unknown) => ({ status: 200, config })),
        onPasswordChangeRequired: jest.fn(),
    };
    return { deps, handle: createAuthErrorHandler(deps) };
};

describe('client response interceptor', () => {
    it('refreshes on 401 and retries the request with the new access token', async () => {
        const { deps, handle } = setUp();

        await handle(authError(401));

        expect(deps.refresh).toHaveBeenCalledTimes(1);
        expect(deps.retry).toHaveBeenCalledWith(expect.objectContaining({
            url: '/api/dashboard',
            headers: expect.objectContaining({ authorization: 'Bearer fresh' }),
        }));
    });

    it('refreshes only once: a retried request that fails again is rejected', async () => {
        const { deps, handle } = setUp();
        const error = authError(401);
        await handle(error);

        await expect(handle(error)).rejects.toBe(error);
        expect(deps.refresh).toHaveBeenCalledTimes(1);
        expect(deps.retry).toHaveBeenCalledTimes(1);
    });

    it('opens the forced password dialog instead of refreshing on password_change_required', async () => {
        const { deps, handle } = setUp();
        const error = authError(403, { code: 'password_change_required' });

        await expect(handle(error)).rejects.toBe(error);
        expect(deps.onPasswordChangeRequired).toHaveBeenCalledTimes(1);
        expect(deps.refresh).not.toHaveBeenCalled();
        expect(deps.retry).not.toHaveBeenCalled();
    });

    it('still refreshes on 403 when no access token was sent yet', async () => {
        const { deps, handle } = setUp();

        await handle(authError(403, 'A token is required for authentication'));

        expect(deps.refresh).toHaveBeenCalledTimes(1);
        expect(deps.retry).toHaveBeenCalledTimes(1);
    });

    it('leaves other errors alone', async () => {
        const { deps, handle } = setUp();
        const error = authError(500, 'boom');

        await expect(handle(error)).rejects.toBe(error);
        expect(deps.refresh).not.toHaveBeenCalled();
    });
});
