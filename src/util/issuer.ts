// CODEX_ISSUER is the iss claim of every access token, and what verifyToken expects back.
// Required, and must be a URL: Codex refuses to start without it (docs/adr/0002).
export const codexIssuer = (): string => {
    const issuer = process.env.CODEX_ISSUER;
    if (!issuer) {
        throw new Error('CODEX_ISSUER is not set');
    }
    return issuer;
};
