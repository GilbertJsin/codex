// CODEX_ISSUER is the iss claim of every access token, and what verifyToken expects back.
// Required, and must be an http(s) URL: Codex refuses to start without it (docs/adr/0002).
// Used exactly as written (no trailing slash added), since iss is compared as a plain string.
export const codexIssuer = (): string => {
    const issuer = process.env.CODEX_ISSUER;
    if (!issuer) {
        throw new Error('CODEX_ISSUER is not set');
    }
    let url: URL;
    try {
        url = new URL(issuer);
    } catch {
        throw new Error('CODEX_ISSUER is not a valid URL');
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        throw new Error('CODEX_ISSUER is not a valid URL');
    }
    return issuer;
};
