// The sign-in page's `return` parameter: where to go once the User is signed in, set by
// /api/auth/authorize when a Torchlit Sign-in finds no Session (docs/adr/0003).
// Only a same-site path to /api/auth/authorize is accepted, so a crafted link can't use the
// sign-in page to send someone elsewhere. Anything else is ignored, as if there were no `return`.

const AUTHORIZE_PREFIX = '/api/auth/authorize?';

// Printable ASCII only, with no space or backslash: browsers read a backslash as a slash and drop
// tabs and line breaks from URLs, either of which could turn the path into another site's address.
const SAFE_CHARACTERS = /^[\x21-\x5b\x5d-\x7e]+$/;

// A fixed path prefix also rules out "//host" and "scheme:" URLs, which would leave the site.
export const isReturnPath = (value: string): boolean =>
    value.startsWith(AUTHORIZE_PREFIX) && SAFE_CHARACTERS.test(value);

// The return path in the sign-in page's querystring (svelte-spa-router's $querystring), or null.
export const returnPathFrom = (querystring: string | undefined): string | null => {
    const values = new URLSearchParams(querystring ?? '').getAll('return');
    if (values.length !== 1) return null;
    return isReturnPath(values[0]) ? values[0] : null;
};
