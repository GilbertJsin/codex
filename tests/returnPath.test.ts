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

    it.each([
        ['/dm', '/dm/64b7f0c2a1d3e4f5a6b7c8d9'],
        ['/tabletop', '/tabletop/64b7f0c2a1d3e4f5a6b7c8d9'],
    ])('returns a %s screen to go back to', (_, returnPath) => {
        expect(returnPathFrom(querystringFor(returnPath))).toBe(returnPath);
    });

    it.each([
        ['another site', 'https://evil.test/dm/64b7f0c2a1d3e4f5a6b7c8d9'],
        ['a protocol-relative URL', '//evil.test/dm/64b7f0c2a1d3e4f5a6b7c8d9'],
        ['a host named like the screen', '//dm/64b7f0c2a1d3e4f5a6b7c8d9'],
        ['a backslash before the path', '/\\evil.test/dm/64b7f0c2a1d3e4f5a6b7c8d9'],
        ['a backslash for a slash', '/dm\\64b7f0c2a1d3e4f5a6b7c8d9'],
        ['a leading space', ' /dm/64b7f0c2a1d3e4f5a6b7c8d9'],
        ['a leading tab inside the slashes', '/\t/dm/64b7f0c2a1d3e4f5a6b7c8d9'],
        ['a trailing line break', '/dm/64b7f0c2a1d3e4f5a6b7c8d9\n'],
        ['no Campaign id', '/dm/'],
        ['an id that is not a Campaign id', '/dm/not-an-id'],
        ['an id that is too long', '/dm/64b7f0c2a1d3e4f5a6b7c8d9a'],
        ['a path below the screen', '/dm/64b7f0c2a1d3e4f5a6b7c8d9/x'],
        ['a path climbing out of the screen', '/dm/64b7f0c2a1d3e4f5a6b7c8d9/../../api/auth/signout'],
        ['a query', '/dm/64b7f0c2a1d3e4f5a6b7c8d9?x=1'],
        ['a fragment', '/tabletop/64b7f0c2a1d3e4f5a6b7c8d9#x'],
        ['a screen that does not exist yet', '/play/64b7f0c2a1d3e4f5a6b7c8d9'],
        ['a path that only starts like a screen', '/dmx/64b7f0c2a1d3e4f5a6b7c8d9'],
    ])('ignores a table screen return path with %s', (_, returnPath) => {
        expect(returnPathFrom(querystringFor(returnPath))).toBeNull();
    });

    it('ignores a return parameter given twice', () => {
        expect(returnPathFrom(`${querystringFor(AUTHORIZE)}&${querystringFor(AUTHORIZE)}`)).toBeNull();
    });
});
