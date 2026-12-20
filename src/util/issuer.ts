// CODEX_ISSUER is the iss claim of every access token, and what verifyToken expects back.
// Required, and must be an http(s) URL: Codex refuses to start without it (docs/adr/0002).
// Used exactly as written (no trailing slash added), since iss is compared as a plain string.
// Validated on first use, then kept: Codex reads it once, on start.
let issuer: string | undefined;

const isHttpUrl = (value: string): boolean => {
    try {
        const { protocol } = new URL(value);
        return protocol === 'https:' || protocol === 'http:';
    } catch {
        return false;
    }
};

export const codexIssuer = (): string => {
    if (issuer !== undefined) return issuer;
    const value = process.env.CODEX_ISSUER;
    if (!value) {
        throw new Error('CODEX_ISSUER is not set');
    }
    if (!isHttpUrl(value)) {
        throw new Error('CODEX_ISSUER is not a valid URL');
    }
    issuer = value;
    return issuer;
};

// For tests that change CODEX_ISSUER: forgets the kept value so the next call reads it again.
export const resetCodexIssuer = () => {
    issuer = undefined;
};
