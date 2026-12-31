import { Collection, ObjectId } from 'mongodb';
import { announceSessionsEnded } from '../src/services/sessionsEnded';
import { useTestDB } from './helpers';
import { settle, until, useTableServer } from './tableSockets';

useTestDB();
const table = useTableServer();

const owner = () => table.joined(table.ownerID, 'owner');
const display = () => table.joined(table.ownerID, 'display');
const player = () => table.joined(table.playerID, 'players');

const showing = (id: string) => ({ shownMap: expect.objectContaining({ id }) });

describe('joining a channel', () => {
    it.each([
        ['the Campaign Owner', 'owner', () => table.ownerID, { ok: true }],
        ['the Campaign Owner', 'display', () => table.ownerID, { ok: true }],
        ['the Campaign Owner', 'players', () => table.ownerID, { ok: false, code: 'not_available' }],
        ['a Player', 'owner', () => table.playerID, { ok: false, code: 'not_available' }],
        ['a Player', 'display', () => table.playerID, { ok: false, code: 'not_available' }],
        ['a Player', 'players', () => table.playerID, { ok: true }],
        ['a stranger', 'players', () => new ObjectId(), { ok: false, code: 'not_available' }],
        ['a stranger', 'display', () => new ObjectId(), { ok: false, code: 'not_available' }],
    ])('answers %s asking for the %s channel', async (_, channel, userID, answer) => {
        const client = await table.connected(userID());

        expect(await table.ask(client, 'join-table', { campaignID: table.campaignID, channel })).toEqual(answer);
    });

    it('refuses a Campaign that does not exist', async () => {
        const client = await table.connected(table.ownerID);

        expect(await table.ask(client, 'join-table', { campaignID: new ObjectId().toString(), channel: 'owner' })).toEqual({ ok: false, code: 'not_available' });
    });

    it.each([
        ['nothing', undefined],
        ['no channel', { campaignID: 'a'.repeat(24) }],
        ['an unknown channel', { campaignID: 'a'.repeat(24), channel: 'gm' }],
        ['an id that is not one', { campaignID: 'vault', channel: 'owner' }],
        ['an object as the id', { campaignID: { $ne: null }, channel: 'owner' }],
    ])('refuses %s', async (_, data) => {
        const client = await table.connected(table.ownerID);

        expect(await table.ask(client, 'join-table', data ?? null)).toEqual({ ok: false, code: 'invalid_request' });
    });

    it('refuses a second channel on the same socket, so the Tabletop Display can never become the Campaign Owner', async () => {
        const tv = await display();

        expect(await tv.ask('join-table', { campaignID: table.campaignID, channel: 'owner' })).toEqual({ ok: false, code: 'already_joined' });
        expect(await tv.ask('show-map', { mapID: table.crypt })).toEqual({ ok: false, code: 'not_allowed' });
    });
});

describe('joining two Campaigns at once', () => {
    it('gets a socket onto one of them only, so that being removed from it leaves nothing behind', async () => {
        const client = await table.connected(table.ownerID);

        const answers = await Promise.all([
            table.ask(client, 'join-table', { campaignID: table.campaignID, channel: 'owner' }),
            table.ask(client, 'join-table', { campaignID: table.otherCampaignID, channel: 'display' }),
        ]);

        expect(answers.filter(answer => answer.ok)).toHaveLength(1);
        expect(answers).toContainEqual({ ok: false, code: 'already_joined' });
        const [socket] = await table.io.fetchSockets();
        expect([...socket.rooms].filter(room => room.startsWith('table:'))).toHaveLength(1);
    });
});

describe('show-map', () => {
    it('shows the map on every channel, each with its own copy', async () => {
        const [dm, tv, phone] = [await owner(), await display(), await player()];

        expect(await dm.ask('show-map', { mapID: table.crypt })).toEqual({ ok: true });
        await until(() => tv.facts.length > 0 && phone.facts.length > 0 && dm.facts.length > 1);

        const shownMap = { id: table.crypt, revision: 'revision-of-crypt', imageUrl: expect.stringMatching(/^\/api\/map-files\/./), width: 30, height: 20, grid: null, view: null };
        expect(tv.facts).toEqual([['map-shown', { seq: 1, state: { shownMap } }]]);
        expect(phone.facts).toEqual([['map-shown', { seq: 1, state: { shownMap } }]]);
        expect(dm.facts).toEqual([
            ['display-connected', { seq: 1, connected: true }],
            ['map-shown', { seq: 2, state: { shownMap, displayConnected: true } }],
        ]);
    });

    it('with no map stops showing any, and that is saved', async () => {
        const [dm, tv, phone] = [await owner(), await display(), await player()];
        await dm.ask('show-map', { mapID: table.crypt });

        expect(await dm.ask('show-map', { mapID: null })).toEqual({ ok: true });
        await until(() => tv.facts.length === 2 && phone.facts.length === 2);

        expect(tv.facts[1]).toEqual(['map-shown', { seq: 2, state: { shownMap: null } }]);
        expect(phone.facts[1]).toEqual(['map-shown', { seq: 2, state: { shownMap: null } }]);
        expect(await dm.ask('get-snapshot')).toMatchObject({ snapshot: { state: { shownMap: null } } });
        expect(await tv.ask('show-map', { mapID: null })).toEqual({ ok: false, code: 'not_allowed' });
    });

    it('is refused on the Display and Players channels, and before joining any, and changes nothing', async () => {
        const [tv, phone] = [await display(), await player()];
        const nowhere = await table.connected(table.ownerID);

        expect(await tv.ask('show-map', { mapID: table.crypt })).toEqual({ ok: false, code: 'not_allowed' });
        expect(await phone.ask('show-map', { mapID: table.crypt })).toEqual({ ok: false, code: 'not_allowed' });
        expect(await table.ask(nowhere, 'show-map', { mapID: table.crypt })).toEqual({ ok: false, code: 'not_joined' });

        expect(await tv.ask('get-snapshot')).toMatchObject({ snapshot: { seq: 0, state: { shownMap: null } } });
        expect(tv.facts).toEqual([]);
    });

    it("refuses a map that is not the Campaign's, and anything that is not a map id", async () => {
        const dm = await owner();
        const elsewhere = await table.insertMap(table.otherCampaignID, 'elsewhere');

        expect(await dm.ask('show-map', { mapID: elsewhere })).toEqual({ ok: false, code: 'no_such_map' });
        expect(await dm.ask('show-map', { mapID: new ObjectId().toString() })).toEqual({ ok: false, code: 'no_such_map' });
        expect(await dm.ask('show-map', { mapID: { $ne: null } })).toEqual({ ok: false, code: 'invalid_request' });
        expect(await dm.ask('show-map', null)).toEqual({ ok: false, code: 'invalid_request' });
        expect(await dm.ask('show-map', {})).toEqual({ ok: false, code: 'invalid_request' });
        expect(dm.facts).toEqual([]);
    });

    it('says so when the server fails, and still handles what comes next', async () => {
        const dm = await owner();
        jest.spyOn(Collection.prototype, 'findOne').mockRejectedValueOnce(<never> new Error('database unavailable'));

        expect(await dm.ask('show-map', { mapID: table.crypt })).toEqual({ ok: false, code: 'failed' });
        expect(await dm.ask('show-map', { mapID: table.crypt })).toEqual({ ok: true });
        jest.restoreAllMocks();
    });

    it("reaches nobody at another Campaign's table", async () => {
        const dm = await owner();
        const elsewhere = await table.joined(table.ownerID, 'display', table.otherCampaignID);

        await dm.ask('show-map', { mapID: table.crypt });
        await settle();

        expect(elsewhere.facts).toEqual([]);
    });
});

describe('set-grid', () => {
    const grid = { x: 12.5, y: -3.25, width: 70.4, height: 69.6, drawn: true, colour: '#ffcc00', strength: 0.4 };

    it('changes the shown map\'s grid on every channel, and is saved', async () => {
        const [dm, tv, phone] = [await owner(), await display(), await player()];
        await dm.ask('show-map', { mapID: table.crypt });

        expect(await dm.ask('set-grid', { mapID: table.crypt, grid })).toEqual({ ok: true });
        await until(() => tv.facts.length === 2 && phone.facts.length === 2 && dm.facts.length === 3);

        expect(tv.facts[1]).toEqual(['grid-changed', { seq: 2, grid }]);
        expect(phone.facts[1]).toEqual(['grid-changed', { seq: 2, grid }]);
        expect(dm.facts[2]).toEqual(['grid-changed', { seq: 3, grid }]);
        expect(await tv.ask('get-snapshot')).toMatchObject({ snapshot: { seq: 2, state: { shownMap: { id: table.crypt, grid } } } });
        expect((await table.listMaps()).body).toMatchObject([{ id: table.crypt, grid }, { id: table.tower, grid: null }]);
    });

    it('saves the grid of a map that is not shown, and tells nobody until it is', async () => {
        const [dm, tv] = [await owner(), await display()];
        await dm.ask('show-map', { mapID: table.crypt });

        expect(await dm.ask('set-grid', { mapID: table.tower, grid })).toEqual({ ok: true });
        await settle();
        expect(tv.facts).toHaveLength(1);

        await dm.ask('show-map', { mapID: table.tower });
        await until(() => tv.facts.length === 2);
        expect(tv.facts[1]).toMatchObject(['map-shown', { state: { shownMap: { id: table.tower, grid } } }]);
    });

    it('is refused on the Display and Players channels, and changes nothing', async () => {
        const [tv, phone] = [await display(), await player()];

        expect(await tv.ask('set-grid', { mapID: table.crypt, grid })).toEqual({ ok: false, code: 'not_allowed' });
        expect(await phone.ask('set-grid', { mapID: table.crypt, grid })).toEqual({ ok: false, code: 'not_allowed' });

        expect((await table.listMaps()).body[0].grid).toBeNull();
    });

    it("refuses a map that is not the Campaign's", async () => {
        const dm = await owner();
        const elsewhere = await table.insertMap(table.otherCampaignID, 'elsewhere');

        expect(await dm.ask('set-grid', { mapID: elsewhere, grid })).toEqual({ ok: false, code: 'no_such_map' });
    });

    it.each([
        ['no grid', undefined],
        ['squares of no width', { ...grid, width: 0 }],
        ['squares too small to tell apart', { ...grid, height: 1 }],
        ['a size that is text', { ...grid, width: '70' }],
        ['an offset missing', { ...grid, x: undefined }],
        ['an offset far off any map', { ...grid, y: 1e9 }],
        ['a colour that is not one', { ...grid, colour: 'url(//example.com)' }],
        ['a strength over 1', { ...grid, strength: 2 }],
    ])('refuses %s', async (_, bad) => {
        const dm = await owner();

        expect(await dm.ask('set-grid', { mapID: table.crypt, grid: bad })).toEqual({ ok: false, code: 'invalid_request' });
        expect((await table.listMaps()).body[0].grid).toBeNull();
    });

    it('is refused for a fit-to-screen map, and one that becomes that loses its grid on every screen', async () => {
        const [dm, tv] = [await owner(), await display()];
        await dm.ask('show-map', { mapID: table.crypt });
        await dm.ask('set-grid', { mapID: table.crypt, grid });

        expect((await table.changeMapKind(table.crypt, 'fit-to-screen')).body.grid).toBeNull();
        await until(() => tv.facts.length === 3);
        expect(tv.facts[2]).toMatchObject(['map-shown', { seq: 3, state: { shownMap: { id: table.crypt, grid: null } } }]);
        expect(await dm.ask('set-grid', { mapID: table.crypt, grid })).toEqual({ ok: false, code: 'not_to_scale' });

        // changed by mistake: the work of lining it up isn't lost
        expect((await table.changeMapKind(table.crypt, 'to-scale')).body.grid).toEqual(grid);
        await until(() => tv.facts.length === 4);
        expect(tv.facts[3]).toMatchObject(['map-shown', { state: { shownMap: { grid } } }]);
    });
});

describe('set-view', () => {
    const grid = { x: 0, y: 0, width: 5, height: 5, drawn: false, colour: '#000000', strength: 0.5 };
    const view = { x: 4, y: -2, rotation: 90 };

    it("changes the shown map's view on every channel, and is saved", async () => {
        const [dm, tv, phone] = [await owner(), await display(), await player()];
        await dm.ask('set-grid', { mapID: table.crypt, grid });
        await dm.ask('show-map', { mapID: table.crypt });

        expect(await dm.ask('set-view', { mapID: table.crypt, view })).toEqual({ ok: true });
        await until(() => tv.facts.length === 2 && phone.facts.length === 2 && dm.facts.length === 3);

        expect(tv.facts[1]).toEqual(['view-changed', { seq: 2, view }]);
        expect(phone.facts[1]).toEqual(['view-changed', { seq: 2, view }]);
        expect(dm.facts[2]).toEqual(['view-changed', { seq: 3, view }]);
        expect(await tv.ask('get-snapshot')).toMatchObject({ snapshot: { seq: 2, state: { shownMap: { id: table.crypt, view } } } });
    });

    it('is kept with its map while another is shown', async () => {
        const [dm, tv] = [await owner(), await display()];
        await dm.ask('set-grid', { mapID: table.crypt, grid });
        await dm.ask('show-map', { mapID: table.crypt });
        await dm.ask('set-view', { mapID: table.crypt, view });

        await dm.ask('show-map', { mapID: table.tower });
        await dm.ask('show-map', { mapID: table.crypt });
        await until(() => tv.facts.length === 4);

        expect(tv.facts[2]).toMatchObject(['map-shown', { state: { shownMap: { id: table.tower, view: null } } }]);
        expect(tv.facts[3]).toMatchObject(['map-shown', { state: { shownMap: { id: table.crypt, view } } }]);
    });

    it('of a map that is not shown is saved, and tells nobody', async () => {
        const [dm, tv] = [await owner(), await display()];
        await dm.ask('set-grid', { mapID: table.tower, grid });
        await dm.ask('show-map', { mapID: table.crypt });

        expect(await dm.ask('set-view', { mapID: table.tower, view })).toEqual({ ok: true });
        await settle();

        expect(tv.facts).toHaveLength(1);
    });

    it('is refused on the Display and Players channels, and before joining any, and changes nothing', async () => {
        const [dm, tv, phone] = [await owner(), await display(), await player()];
        const nowhere = await table.connected(table.ownerID);
        await dm.ask('set-grid', { mapID: table.crypt, grid });
        await dm.ask('show-map', { mapID: table.crypt });

        expect(await tv.ask('set-view', { mapID: table.crypt, view })).toEqual({ ok: false, code: 'not_allowed' });
        expect(await phone.ask('set-view', { mapID: table.crypt, view })).toEqual({ ok: false, code: 'not_allowed' });
        expect(await table.ask(nowhere, 'set-view', { mapID: table.crypt, view })).toEqual({ ok: false, code: 'not_joined' });

        expect(await dm.ask('get-snapshot')).toMatchObject({ snapshot: { state: { shownMap: { view: null } } } });
    });

    it("refuses a map that is not the Campaign's, has no grid, or is fit-to-screen", async () => {
        const dm = await owner();
        const elsewhere = await table.insertMap(table.otherCampaignID, 'elsewhere');
        await dm.ask('set-grid', { mapID: table.crypt, grid });
        await table.changeMapKind(table.crypt, 'fit-to-screen');

        expect(await dm.ask('set-view', { mapID: elsewhere, view })).toEqual({ ok: false, code: 'no_such_map' });
        expect(await dm.ask('set-view', { mapID: table.tower, view })).toEqual({ ok: false, code: 'no_grid' });
        expect(await dm.ask('set-view', { mapID: table.crypt, view })).toEqual({ ok: false, code: 'not_to_scale' });
    });

    it.each([
        ['no view', undefined],
        ['part of a square', { ...view, x: 0.5 }],
        ['a place far off any map', { ...view, y: 1e9 }],
        ['a place that is text', { ...view, x: '4' }],
        ['a slanted rotation', { ...view, rotation: 45 }],
        ['a whole turn', { ...view, rotation: 360 }],
        ['no rotation', { x: 1, y: 1 }],
    ])('refuses %s', async (_, bad) => {
        const dm = await owner();
        await dm.ask('set-grid', { mapID: table.crypt, grid });

        expect(await dm.ask('set-view', { mapID: table.crypt, view: bad })).toEqual({ ok: false, code: 'invalid_request' });
    });
});

describe('get-snapshot', () => {
    it('gives each channel the saved state in its own copy, with its own number', async () => {
        const [dm, tv, phone] = [await owner(), await display(), await player()];
        await dm.ask('show-map', { mapID: table.crypt });
        await dm.ask('show-map', { mapID: table.tower });

        expect(await dm.ask('get-snapshot')).toEqual({ ok: true, snapshot: { seq: 3, state: { ...showing(table.tower), displayConnected: true } } });
        expect(await tv.ask('get-snapshot')).toEqual({ ok: true, snapshot: { seq: 2, state: showing(table.tower) } });
        expect(await phone.ask('get-snapshot')).toEqual({ ok: true, snapshot: { seq: 2, state: showing(table.tower) } });
    });

    it('is refused before joining a channel', async () => {
        expect(await table.ask(await table.connected(table.ownerID), 'get-snapshot')).toEqual({ ok: false, code: 'not_joined' });
    });
});

describe('numbering and ordering', () => {
    it("leaves no hole in the other channels' numbers for a fact only the Campaign Owner gets", async () => {
        const [dm, tv] = [await owner(), await display()];
        await dm.ask('show-map', { mapID: table.crypt });
        const secondTv = await display();
        tv.client.disconnect();
        secondTv.client.disconnect();
        const phone = await player();
        await until(() => dm.facts.length === 3);
        const lastTv = await display();
        await dm.ask('show-map', { mapID: table.tower });
        await until(() => lastTv.facts.length > 0 && phone.facts.length > 0);

        expect(dm.facts.map(([event, { seq }]) => [event, seq])).toEqual([
            ['display-connected', 1], ['map-shown', 2], ['display-connected', 3], ['display-connected', 4], ['map-shown', 5],
        ]);
        expect(lastTv.facts.map(([, { seq }]) => seq)).toEqual([2]);
        expect(phone.facts.map(([, { seq }]) => seq)).toEqual([2]);
    });

    it("handles a Campaign's requests one at a time, in the order they came, however long each takes", async () => {
        const [dm, tv] = [await owner(), await display()];
        // the first request's first read is the slow one
        const findOne = Collection.prototype.findOne;
        jest.spyOn(Collection.prototype, 'findOne').mockImplementationOnce(async function (this: Collection, ...args: any[]) {
            await settle();
            return (<any> findOne).apply(this, args);
        });

        const asked = [table.crypt, table.tower, table.crypt, table.tower];
        const answers = asked.map(mapID => dm.ask('show-map', { mapID }));
        const snapshot = dm.ask('get-snapshot');
        expect(await Promise.all(answers)).toEqual(asked.map(() => ({ ok: true })));
        await until(() => tv.facts.length === 4);
        jest.restoreAllMocks();

        expect(tv.facts.map(([, fact]) => [fact.seq, fact.state.shownMap.id])).toEqual(asked.map((id, i) => [i + 1, id]));
        expect(await snapshot).toMatchObject({ snapshot: { seq: 5, state: { shownMap: { id: table.tower } } } });
    });
});

describe('preparing maps', () => {
    it('sends nothing when a map is changed or one not shown is deleted', async () => {
        const [dm, tv, phone] = [await owner(), await display(), await player()];
        await dm.ask('show-map', { mapID: table.crypt });
        await until(() => tv.facts.length === 1 && phone.facts.length === 1);

        expect((await table.renameMap(table.crypt, 'The crypt of the traitor')).status).toBe(200);
        expect((await table.deleteMap(table.tower)).status).toBe(204);
        await settle();

        expect(tv.facts).toHaveLength(1);
        expect(phone.facts).toHaveLength(1);
        expect(JSON.stringify(await tv.ask('get-snapshot'))).not.toContain('traitor');
    });

    it('shows no map any more once the shown one is deleted', async () => {
        const [dm, tv] = [await owner(), await display()];
        await dm.ask('show-map', { mapID: table.crypt });

        expect((await table.deleteMap(table.crypt)).status).toBe(204);
        await until(() => tv.facts.length === 2);

        expect(tv.facts[1]).toEqual(['map-shown', { seq: 2, state: { shownMap: null } }]);
        expect(await dm.ask('get-snapshot')).toMatchObject({ snapshot: { state: { shownMap: null } } });
    });
});

describe('whether a Tabletop Display is connected', () => {
    it('is told to the Campaign Owner alone, and only when it changes', async () => {
        const [dm, phone] = [await owner(), await player()];
        expect(await dm.ask('get-snapshot')).toMatchObject({ snapshot: { state: { displayConnected: false } } });

        const [tv, secondTv] = [await display(), await display()];
        tv.client.disconnect();
        await settle();
        expect(dm.facts).toEqual([['display-connected', { seq: 1, connected: true }]]);

        secondTv.client.disconnect();
        await until(() => dm.facts.length === 2);
        expect(dm.facts[1]).toEqual(['display-connected', { seq: 2, connected: false }]);
        expect(phone.facts).toEqual([]);
        expect(secondTv.facts).toEqual([]);
    });
});

describe('leaving the table', () => {
    it('tells every channel when the Campaign is deleted, and takes them off it', async () => {
        const all = [await owner(), await display(), await player()];

        expect((await table.deleteCampaign()).status).toBe(200);
        await until(() => all.every(({ facts }) => facts.some(([event]) => event === 'campaign-deleted')));

        for (const { ask } of all) expect(await ask('get-snapshot')).toEqual({ ok: false, code: 'not_joined' });
    });

    it('tells a kicked Player and takes them off the channel, and leaves the others on theirs', async () => {
        const [dm, phone] = [await owner(), await player()];

        expect((await table.kickPlayer()).status).toBe(200);
        await until(() => phone.facts.length > 0);
        await dm.ask('show-map', { mapID: table.crypt });
        await settle();

        expect(phone.facts).toEqual([['kicked-from-campaign', { campaignID: table.campaignID }]]);
        expect(await phone.ask('join-table', { campaignID: table.campaignID, channel: 'players' })).toEqual({ ok: false, code: 'not_available' });
        expect(dm.facts).toHaveLength(1);
    });

    it('takes off a Campaign deleted while a socket is joining it', async () => {
        const client = await table.connected(table.ownerID);
        const findOne = Collection.prototype.findOne;
        jest.spyOn(Collection.prototype, 'findOne').mockImplementationOnce(async function (this: Collection, ...args: any[]) {
            const answer = await (<any> findOne).apply(this, args);
            await table.deleteCampaign();
            return answer;
        });

        await table.ask(client, 'join-table', { campaignID: table.campaignID, channel: 'display' });
        await settle();
        jest.restoreAllMocks();

        expect(await table.ask(client, 'get-snapshot')).toEqual({ ok: false, code: 'not_joined' });
    });

    it("ends the Tabletop Display's connection with its Session", async () => {
        const sessionID = new ObjectId();
        const client = await table.connected(table.ownerID, sessionID);
        await table.ask(client, 'join-table', { campaignID: table.campaignID, channel: 'display' });

        announceSessionsEnded([sessionID.toString()]);

        await until(() => !client.connected);
    });
});
