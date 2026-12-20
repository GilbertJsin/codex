import { returnPathFrom } from '../src/client/src/returnPath';

const AUTHORIZE = '/api/auth/authorize?response_type=code&client_id=torchlit&redirect_uri=https%3A%2F%2Ftorchlit.test%2Fauth%2Fcallback&state=s&code_challenge=c&code_challenge_method=S256';

// The sign-in page's querystring, as /api/auth/authorize builds it.
const querystringFor = (returnPath: string) => `return=${encodeURIComponent(returnPath)}`;

describe('returnPathFrom, reading the sign-in page querystring', () => {
    it('returns an authorize request to go back to', () => {
        expect(returnPathFrom(querystringFor(AUTHORIZE))).toBe(AUTHORIZE);
    });

    it('finds it among other parameters', () => {
        expect(returnPathFrom(`invite=abc&${querystringFor(AUTHORIZE)}`)).toBe(AUTHORIZE);
    });

    it.each([
        ['no querystring', undefined],
        ['an empty querystring', ''],
        ['no return parameter', 'invite=abc'],
        ['an empty return parameter', 'return='],
    ])('returns null for %s', (_, querystring) => {
        expect(returnPathFrom(querystring)).toBeNull();
    });

    it.each([
        ['another site', 'https://evil.test/api/auth/authorize?x=1'],
        ['a protocol-relative URL', '//evil.test/api/auth/authorize?x=1'],
        ['a javascript: URL', 'javascript:alert(1)//api/auth/authorize?'],
        ['another Codex path', '/api/auth/signout?x=1'],
        ['a path that only starts like authorize', '/api/auth/authorizeX?x=1'],
        ['authorize without its query', '/api/auth/authorize'],
        ['a path climbing out of authorize', '/api/auth/authorize/../../x?y=1'],
        ['a backslash, which browsers read as a slash', '/api/auth/authorize?x=1\\evil'],
        ['a backslash before the path', '/\\evil.test/api/auth/authorize?x=1'],
        ['a line break', '/api/auth/authorize?x=1\n'],
        ['a leading space', ' /api/auth/authorize?x=1'],
        ['a double slash in the path', '/api//auth/authorize?x=1'],
    ])('ignores a return path to %s', (_, returnPath) => {
        expect(returnPathFrom(querystringFor(returnPath))).toBeNull();
    });

    it('ignores a return parameter given twice', () => {
        expect(returnPathFrom(`${querystringFor(AUTHORIZE)}&${querystringFor(AUTHORIZE)}`)).toBeNull();
    });
});
