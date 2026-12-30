// The sign-in page's `return` parameter: where to go once the User is signed in. Set by /api/auth/authorize
// when a Torchlit Sign-in finds no Session (docs/adr/0003), and by the table screens (src/table) when they do.
// Only a same-site path to one of those is accepted, so a crafted link can't use the sign-in page to send
// someone elsewhere. Anything else is ignored, as if there were no `return`.

const AUTHORIZE_PREFIX = '/api/auth/authorize?';

// Printable ASCII only, with no space or backslash: browsers read a backslash as a slash and drop
// tabs and line breaks from URLs, either of which could turn the path into another site's address.
const SAFE_CHARACTERS = /^[\x21-\x5b\x5d-\x7e]+$/;

// The whole path, with nothing after the Campaign id.
const TABLE_SCREEN = /^\/(dm|tabletop)\/[0-9a-f]{24}$/;

// A fixed path prefix also rules out "//host" and "scheme:" URLs, which would leave the site.
export const isReturnPath = (value: string): boolean =>
    TABLE_SCREEN.test(value) || (value.startsWith(AUTHORIZE_PREFIX) && SAFE_CHARACTERS.test(value));

// The return path in the sign-in page's querystring (svelte-spa-router's $querystring), or null.
export const returnPathFrom = (querystring: string | undefined): string | null => {
    const values = new URLSearchParams(querystring ?? '').getAll('return');
    if (values.length !== 1) return null;
    return isReturnPath(values[0]) ? values[0] : null;
};

// How the client moves on: a full page load (to leave the single-page app for an /api path or a table screen), or a hash route.
export interface Navigation {
    assign: (path: string) => void;
    replace: (route: string) => void;
}

// Where to go once the User is signed in, from the sign-in page: back to the Torchlit Sign-in or table screen that sent them,
// unless the forced Password Change comes first (it calls this again once it's done); otherwise to the dashboard,
// keeping the querystring (it reads `invite`).
export const continueAfterSignIn = (querystring: string | undefined, mustChangePassword: boolean, navigate: Navigation): void => {
    const returnPath = returnPathFrom(querystring);
    if (!returnPath) navigate.replace(`/${querystring ? `?${querystring}` : ''}`);
    else if (!mustChangePassword) navigate.assign(returnPath);
};
