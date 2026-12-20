import { signIn, signUp } from '../src/client/src/signIn';

const AUTHORIZE = '/api/auth/authorize?response_type=code&client_id=torchlit&state=s';
// The sign-in page's querystring when a Torchlit Sign-in sent the User there.
const WITH_RETURN = `return=${encodeURIComponent(AUTHORIZE)}`;
const CREDENTIALS = { username: 'player', password: 'hunter22', salt: '' };

// The sign-in page's side of the HTTP API: answers per endpoint, and what the page did with them.
const setUp = (signin: { mustChangePassword?: boolean } | 'fails' = {}, signup: 'fails' | 'ok' = 'ok') => {
    const deps = {
        post: jest.fn(async (url: string, _body: unknown) => {
            if (url === '/auth/signup') {
                if (signup === 'fails') throw { response: { status: 409 } };
                return { status: 201, data: 'Sign-up successful' };
            }
            if (signin === 'fails') throw { response: { status: 401 } };
            return { status: 200, data: { accessToken: 'token', ...(signin.mustChangePassword && { mustChangePassword: true }) } };
        }),
        setTokens: jest.fn(),
        navigate: { assign: jest.fn(), replace: jest.fn() },
    };
    return deps;
};

describe('signing in on the sign-in page', () => {
    it('keeps the tokens and goes on to the dashboard, with the querystring', async () => {
        const deps = setUp();

        await signIn(deps, CREDENTIALS, 'invite=abc');

        expect(deps.post).toHaveBeenCalledWith('/auth/signin', CREDENTIALS);
        expect(deps.setTokens).toHaveBeenCalledWith('token', false);
        expect(deps.navigate.replace).toHaveBeenCalledWith('/?invite=abc');
        expect(deps.navigate.assign).not.toHaveBeenCalled();
    });

    it('goes back to the Torchlit Sign-in that sent the User', async () => {
        const deps = setUp();

        await signIn(deps, CREDENTIALS, WITH_RETURN);

        expect(deps.navigate.assign).toHaveBeenCalledWith(AUTHORIZE);
        expect(deps.navigate.replace).not.toHaveBeenCalled();
    });

    it('stays for the forced Password Change before going back to Torchlit', async () => {
        const deps = setUp({ mustChangePassword: true });

        await signIn(deps, CREDENTIALS, WITH_RETURN);

        expect(deps.setTokens).toHaveBeenCalledWith('token', true);
        expect(deps.navigate.assign).not.toHaveBeenCalled();
        expect(deps.navigate.replace).not.toHaveBeenCalled();
    });

    it('throws when sign-in fails, and goes nowhere', async () => {
        const deps = setUp('fails');

        await expect(signIn(deps, CREDENTIALS, WITH_RETURN)).rejects.toBeDefined();
        expect(deps.setTokens).not.toHaveBeenCalled();
        expect(deps.navigate.assign).not.toHaveBeenCalled();
    });
});

describe('signing up on the sign-in page', () => {
    it('only signs up, for the User to sign in next, without a Torchlit return', async () => {
        const deps = setUp();

        expect(await signUp(deps, CREDENTIALS, 'invite=abc')).toBe('signed_up');

        expect(deps.post).toHaveBeenCalledTimes(1);
        expect(deps.post).toHaveBeenCalledWith('/auth/signup', CREDENTIALS);
        expect(deps.navigate.replace).not.toHaveBeenCalled();
    });

    it('signs straight in with the same credentials and returns to Torchlit, when a Torchlit Sign-in sent the User', async () => {
        const deps = setUp();

        expect(await signUp(deps, CREDENTIALS, WITH_RETURN)).toBe('signed_in');

        expect(deps.post).toHaveBeenNthCalledWith(1, '/auth/signup', CREDENTIALS);
        expect(deps.post).toHaveBeenNthCalledWith(2, '/auth/signin', CREDENTIALS);
        expect(deps.setTokens).toHaveBeenCalledWith('token', false);
        expect(deps.navigate.assign).toHaveBeenCalledWith(AUTHORIZE);
    });

    it('stays for the forced Password Change when the signed-up User must change their password', async () => {
        const deps = setUp({ mustChangePassword: true });

        expect(await signUp(deps, CREDENTIALS, WITH_RETURN)).toBe('signed_in');

        expect(deps.navigate.assign).not.toHaveBeenCalled();
    });

    it('falls back to signing in by hand if the sign-in after sign-up fails', async () => {
        const deps = setUp('fails');

        expect(await signUp(deps, CREDENTIALS, WITH_RETURN)).toBe('signed_up');

        expect(deps.navigate.assign).not.toHaveBeenCalled();
    });

    it('throws when sign-up fails, without signing in', async () => {
        const deps = setUp({}, 'fails');

        await expect(signUp(deps, CREDENTIALS, WITH_RETURN)).rejects.toEqual({ response: { status: 409 } });
        expect(deps.post).toHaveBeenCalledTimes(1);
    });
});
