// The sign-in page's Sign-in and Sign-up, without the page itself.
import { continueAfterSignIn, Navigation, returnPathFrom } from './returnPath';

export interface Credentials {
    username: string;
    password: string;
    // the honeypot field
    salt: string;
}

export interface SignInDeps {
    // axiosPublic.post: resolves with the response, throws for an error status
    post: (url: string, body: Credentials) => Promise<{ status: number, data: any }>;
    setTokens: (accessToken: string, mustChangePassword: boolean) => void;
    navigate: Navigation;
}

// Signs in, keeps the tokens, and moves on (see continueAfterSignIn). Throws if sign-in fails.
export const signIn = async (deps: SignInDeps, credentials: Credentials, querystring: string | undefined): Promise<void> => {
    const response = await deps.post('/auth/signin', credentials);
    const mustChangePassword = response.data.mustChangePassword === true;
    deps.setTokens(response.data.accessToken, mustChangePassword);
    continueAfterSignIn(querystring, mustChangePassword, deps.navigate);
};

// Signs up. When a Torchlit Sign-in or a table screen sent the User here, also signs them straight in with the same
// credentials, so Sign-up returns there too (docs/adr/0003): 'signed_in'. Otherwise, or if that
// sign-in fails, 'signed_up': the User signs in next. Throws if sign-up fails.
export const signUp = async (deps: SignInDeps, credentials: Credentials, querystring: string | undefined): Promise<'signed_up' | 'signed_in'> => {
    await deps.post('/auth/signup', credentials);
    if (returnPathFrom(querystring) === null) return 'signed_up';
    try {
        await signIn(deps, credentials, querystring);
        return 'signed_in';
    } catch {
        return 'signed_up';
    }
};
