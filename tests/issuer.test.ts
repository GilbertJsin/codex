import { codexIssuer, resetCodexIssuer } from '../src/util/issuer';

const withIssuer = (value: string | undefined, fn: () => void) => {
    const saved = process.env.CODEX_ISSUER;
    if (value === undefined) delete process.env.CODEX_ISSUER; else process.env.CODEX_ISSUER = value;
    resetCodexIssuer();
    try { fn(); } finally { process.env.CODEX_ISSUER = saved; resetCodexIssuer(); }
};

describe('CODEX_ISSUER', () => {
    it('is the issuer when it is an http or https URL', () => {
        withIssuer('https://codex.example.org', () => expect(codexIssuer()).toBe('https://codex.example.org'));
        withIssuer('http://192.168.1.20:3000', () => expect(codexIssuer()).toBe('http://192.168.1.20:3000'));
    });

    it.each([
        ['unset', undefined, 'CODEX_ISSUER is not set'],
        ['empty', '', 'CODEX_ISSUER is not set'],
        ['not a URL', 'codex', 'CODEX_ISSUER is not a valid URL'],
        ['a host without a scheme', 'codex.example.org', 'CODEX_ISSUER is not a valid URL'],
        ['a URL that is not http or https', 'mailto:codex@example.org', 'CODEX_ISSUER is not a valid URL'],
    ])('refuses an issuer that is %s', (_, value, message) => {
        withIssuer(value, () => expect(() => codexIssuer()).toThrow(message));
    });

    it('is read once, as Codex started with it', () => {
        withIssuer('https://codex.example.org', () => {
            codexIssuer();
            process.env.CODEX_ISSUER = 'https://elsewhere.example.org';

            expect(codexIssuer()).toBe('https://codex.example.org');
        });
    });
});
