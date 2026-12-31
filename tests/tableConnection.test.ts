import { EventEmitter } from 'events';
import { ObjectId } from 'mongodb';
import { announceSessionsEnded } from '../src/services/sessionsEnded';
import type { TableChannel, TableOn } from '../src/interfaces/TableEvents';
import { connectTable } from '../src/table/src/tableConnection';
import { makeSocketToken, useTestDB } from './helpers';
import { settle, until, useTableServer } from './tableSockets';

useTestDB();
const server = useTableServer();

// A table screen's connection as useTable.ts sets one up, on a Session of its own.
const open = async <Channel extends TableChannel>(channel: Channel, options: { token?: string, userID?: ObjectId, refresh?: () => Promise<'refreshed' | 'sign-in' | 'error'> } = {}) => {
    const sessionID = new ObjectId();
    const goodToken = await makeSocketToken(options.userID ?? server.ownerID, 'owner', sessionID);
    const token = { current: options.token ?? goodToken };
    const socket = server.createClient({ autoConnect: false, auth: (send: (data: object) => void) => send({ token: token.current }) });
    const screen = {
        socket, sessionID, token, goodToken,
        view: <{ state: TableOn[Channel] | null, live: boolean }> { state: null, live: false },
        views: <boolean[]> [],
        ended: <string[]> [],
        refreshes: 0,
        table: <ReturnType<typeof connectTable>> <unknown> undefined,
    };
    screen.table = connectTable(socket, {
        campaignID: server.campaignID,
        channel,
        retryAfter: 50,
        refresh: async () => {
            screen.refreshes++;
            return options.refresh ? options.refresh() : 'refreshed';
        },
        onChange: view => { screen.view = view; screen.views.push(view.live); },
        onEnded: reason => { screen.ended.push(reason); },
    });
    return screen;
};

const live = async <Channel extends TableChannel>(channel: Channel) => {
    const screen = await open(channel);
    await until(() => screen.view.live);
    return screen;
};

const shownOn = (screen: { view: { state: { shownMap: { id: string } | null } | null } }) => screen.view.state?.shownMap?.id;

const serverSocket = async (screen: { socket: { id?: string } }) =>
    (await server.io.fetchSockets()).find(socket => socket.id === screen.socket.id)!;

const displayRoom = () => `table:${server.campaignID}:display`;

describe('a table screen', () => {
    it('gets the current state when it opens, then every change as it happens', async () => {
        const dm = await live('owner');
        expect(dm.view.state).toEqual({ shownMap: null, displayConnected: false });

        const tv = await live('display');
        await until(() => dm.view.state?.displayConnected === true);
        expect(await dm.table.showMap(server.crypt)).toBe(true);
        await until(() => shownOn(tv) === server.crypt && shownOn(dm) === server.crypt);

        const reloaded = await live('display');
        expect(shownOn(reloaded)).toBe(server.crypt);
        const reloadedDm = await live('owner');
        expect(shownOn(reloadedDm)).toBe(server.crypt);
        expect(reloadedDm.view.state?.displayConnected).toBe(true);
    });

    it("follows the shown map's grid as it is lined up, and says when it could not be changed", async () => {
        const grid = { x: 1.5, y: 2, width: 10.25, height: 10, drawn: true, colour: '#000000', strength: 0.5 };
        const [dm, tv] = [await live('owner'), await live('display')];
        await dm.table.showMap(server.crypt);

        expect(await dm.table.setGrid(server.crypt, grid)).toBe(true);
        await until(() => tv.view.state?.shownMap?.grid != null && dm.view.state?.shownMap?.grid != null);

        expect(tv.view.state?.shownMap).toMatchObject({ id: server.crypt, grid });
        expect(dm.view.state?.shownMap).toMatchObject({ id: server.crypt, grid });
        expect(await dm.table.setGrid(new ObjectId().toString(), grid)).toBe(false);
    });

    it("follows the shown map's view when it is sent, and has it again after a reload", async () => {
        const grid = { x: 0, y: 0, width: 5, height: 5, drawn: false, colour: '#000000', strength: 0.5 };
        const view = { x: 2, y: 1, rotation: 270 } as const;
        const [dm, tv] = [await live('owner'), await live('display')];
        await dm.table.setGrid(server.crypt, grid);
        await dm.table.showMap(server.crypt);

        expect(await dm.table.setView(server.crypt, view)).toBe(true);
        await until(() => tv.view.state?.shownMap?.view != null && dm.view.state?.shownMap?.view != null);

        expect(tv.view.state?.shownMap).toMatchObject({ id: server.crypt, grid, view });
        expect(dm.view.state?.shownMap).toMatchObject({ id: server.crypt, grid, view });
        expect((await live('display')).view.state?.shownMap).toMatchObject({ view });
        expect(await dm.table.setView(server.tower, view)).toBe(false);
    });

    it('says when a map could not be shown', async () => {
        const dm = await live('owner');

        expect(await dm.table.showMap(new ObjectId().toString())).toBe(false);
    });

    it('catches up from a snapshot when it missed a fact', async () => {
        const [dm, tv] = [await live('owner'), await live('display')];
        await until(() => dm.view.state?.displayConnected === true);

        // the Campaign Owner's screen misses the map being shown; the next fact it gets says nothing of it
        const socket = await serverSocket(dm);
        socket.leave(`table:${server.campaignID}:owner`);
        await dm.table.showMap(server.crypt);
        await until(() => shownOn(tv) === server.crypt);
        expect(shownOn(dm)).toBeUndefined();
        socket.join(`table:${server.campaignID}:owner`);
        tv.table.close();

        await until(() => shownOn(dm) === server.crypt);
        expect(dm.view.state?.displayConnected).toBe(false);
    });

    it('goes by the snapshot, not by a fact that leaves a gap', async () => {
        const tv = await live('display');

        server.io.to(displayRoom()).emit('map-shown', { seq: 7, state: { shownMap: { id: 'bogus', revision: '', imageUrl: '' } } });
        await settle();

        expect(tv.view).toEqual({ state: { shownMap: null }, live: true });
        // and says it is behind until it has caught up
        expect(tv.views.slice(-2)).toEqual([false, true]);
    });

    it('keeps its picture while the connection is dropped, then catches up with what it missed', async () => {
        const [dm, tv] = [await live('owner'), await live('display')];
        await dm.table.showMap(server.crypt);
        await until(() => shownOn(tv) === server.crypt);

        tv.socket.io.engine.close();
        await until(() => !tv.view.live);
        expect(shownOn(tv)).toBe(server.crypt);
        await dm.table.showMap(server.tower);

        await until(() => tv.view.live);
        expect(shownOn(tv)).toBe(server.tower);
        expect(tv.ended).toEqual([]);
    });
});

describe('when its access token has expired', () => {
    it('refreshes and carries on, without clearing the screen', async () => {
        const [dm, tv] = [await live('owner'), await live('display')];
        await dm.table.showMap(server.crypt);
        await until(() => shownOn(tv) === server.crypt);
        const cleared = jest.fn();
        const socket = await serverSocket(tv);

        // as the server does when the token's time is up
        socket.emit('token-expired');
        socket.disconnect(true);
        await until(() => { if (!tv.view.state) cleared(); return tv.refreshes === 1 && tv.view.live; });

        expect(cleared).not.toHaveBeenCalled();
        expect(tv.ended).toEqual([]);
    });

    it('refreshes when a connect is refused for it', async () => {
        const tv = await open('display', { token: 'expired', refresh: async () => { tv.token.current = tv.goodToken; return 'refreshed'; } });

        await until(() => tv.view.live);
    });

    it('tries again when Codex could not be reached to refresh, rather than signing out', async () => {
        const tv = await open('display', { token: 'expired', refresh: async () => {
            if (tv.refreshes < 3) return 'error';
            tv.token.current = tv.goodToken;
            return 'refreshed';
        } });

        await until(() => tv.view.live);
        expect(tv.ended).toEqual([]);
    });

    it.each<[string, 'refreshed' | 'sign-in']>([
        ['the Session is over', 'sign-in'],
        ['the refreshed token is refused too', 'refreshed'],
    ])('ends when %s', async (_, refreshed) => {
        const tv = await open('display', { token: 'expired', refresh: async () => refreshed });

        await until(() => tv.ended.length > 0);
        await settle();

        expect(tv.ended).toEqual(['signed-out']);
        expect(tv.refreshes).toBe(1);
    });
});

describe('an outage straight after a refresh', () => {
    it('refreshes again when the token has expired by the time Codex is back, rather than signing out', async () => {
        const socket = Object.assign(new EventEmitter(), { connect: jest.fn(), disconnect: jest.fn(), active: true, timeout: () => ({ emit: () => {} }) });
        const [refresh, onEnded] = [jest.fn(async () => <const> 'refreshed'), jest.fn()];
        connectTable(socket, { campaignID: server.campaignID, channel: 'display', refresh, onChange: () => {}, onEnded });
        const refused = Object.assign(new Error('invalid_token'), { data: { code: 'invalid_token' } });

        socket.emit('connect_error', refused);
        await until(() => socket.connect.mock.calls.length === 2);
        socket.emit('connect_error', new Error('websocket error'));
        socket.emit('connect_error', refused);

        expect(refresh).toHaveBeenCalledTimes(2);
        expect(onEnded).not.toHaveBeenCalled();
    });
});

describe('ending', () => {
    it.each<[string, string, (screen: { sessionID: ObjectId }) => unknown]>([
        ['signing out', 'signed-out', ({ sessionID }) => announceSessionsEnded([sessionID.toString()])],
        ['deleting the Campaign', 'not-available', () => server.deleteCampaign()],
    ])('%s clears the Tabletop Display and ends its connection for good', async (_, reason, end) => {
        const [dm, tv] = [await live('owner'), await live('display')];
        await dm.table.showMap(server.crypt);
        await until(() => shownOn(tv) === server.crypt);

        await end(tv);
        await until(() => tv.ended.length > 0);
        await settle();

        expect(tv.view).toEqual({ state: null, live: false });
        expect(tv.ended).toEqual([reason]);
        expect(tv.socket.connected).toBe(false);
        expect(tv.refreshes).toBe(0);
    });

    it('ends for someone who may not open it', async () => {
        const stranger = await open('display', { userID: new ObjectId() });

        await until(() => stranger.ended.length > 0);

        expect(stranger.ended).toEqual(['not-available']);
        expect(stranger.socket.connected).toBe(false);
    });

    it('says nothing more once the screen is closed', async () => {
        const tv = await live('display');

        tv.table.close();
        await settle();

        expect(tv.socket.connected).toBe(false);
        expect(tv.ended).toEqual([]);
        expect(tv.view.live).toBe(true);
    });
});
