import { parseRoute, signInUrl } from '../src/table/src/route';
import { returnPathFrom } from '../src/client/src/returnPath';

const ID = '64b7f0c2a1d3e4f5a6b7c8d9';

describe('the table screens\' paths', () => {
    it.each([
        [`/dm/${ID}`, { screen: 'dm', campaignID: ID }],
        [`/tabletop/${ID}`, { screen: 'tabletop', campaignID: ID }],
        [`/dm/${ID}/`, { screen: 'dm', campaignID: ID }],
    ])('reads %s', (path, route) => {
        expect(parseRoute(path)).toEqual(route);
    });

    it.each(['/', '/dm', '/dm/', '/dm/not-an-id', `/play/${ID}`, `/dm/${ID}/x`])('finds no screen at %s', (path) => {
        expect(parseRoute(path)).toBeNull();
    });

    it.each([`/dm/${ID}`, `/tabletop/${ID}`, `/dm/${ID}/`])('goes from %s to a sign-in page that comes back', (path) => {
        const [page, querystring] = signInUrl(parseRoute(path)!).split('?');

        expect(page).toBe('/#/auth');
        expect(returnPathFrom(querystring)).toBe(path.replace(/\/$/, ''));
    });
});
