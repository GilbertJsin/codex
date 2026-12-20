import { createServer, Server as HttpServer } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { Server } from 'socket.io';
import { io as connectClient, ManagerOptions, Socket as ClientSocket, SocketOptions } from 'socket.io-client';
import { handshakeAuth, wireCampaignSocket } from '../src/client/src/socketAuth';
import { getCollection } from '../src/db/Mongo';
import { announceCampaignRemoval } from '../src/services/campaignRemovals';
import { sessionRoom, setUpSockets } from '../src/sockets';
import { signAccessToken } from '../src/util/accessToken';
import { signingKeys } from '../src/util/signingKeys';
import { insertSession, useTestDB } from './helpers';

useTestDB();

let httpServer: HttpServer;
let io: Server;
let url: string;
const clients: ClientSocket[] = [];

beforeAll(async () => {
    httpServer = createServer();
    io = new Server(httpServer);
    setUpSockets(io);
    await new Promise<void>(resolve => httpServer.listen(0, resolve));
    url = `http://localhost:${(httpServer.address() as AddressInfo).port}`;
});

afterEach(() => {
    clients.splice(0).forEach(client => client.disconnect());
});

afterAll(async () => {
    io.close();
    await new Promise(resolve => httpServer.close(resolve));
});

const connect = (options: Partial<ManagerOptions & SocketOptions> = {}) => {
    const client = connectClient(url, { transports: ['websocket'], reconnection: false, forceNew: true, ...options });
    clients.push(client);
    return client;
};

const connected = (client: ClientSocket) => new Promise<void>((resolve, reject) => {
    client.once('connect', () => resolve());
    client.once('connect_error', reject);
});

const nextDisconnect = (client: ClientSocket) => new Promise<string>(resolve => client.once('disconnect', resolve));

// The Session the tokens below are issued to, stored before each test (the handshake refuses a token whose Session is gone).
let sessionID: ObjectId;
beforeEach(async () => {
    sessionID = await insertSession(new ObjectId());
});

// An access token like signAccessToken's, but one that expires `seconds` from now rather than in 600 s.
// exp is in whole seconds, so it can come up to a second sooner: anything meant to connect first needs at least 2.
const tokenExpiringIn = (userID: ObjectId, seconds: number) => jwt.sign(
    { sub: userID.toString(), preferred_username: `user-${userID}`, iss: 'https://codex.test', aud: 'codex', sid: sessionID.toString(), exp: Math.floor(Date.now() / 1000) + seconds },
    signingKeys().current.privateKey,
    { algorithm: 'RS256', keyid: signingKeys().current.kid },
);

describe('a socket whose access token expires', () => {
    it("is told token-expired, then disconnected by the server, once the token's exp passes", async () => {
        const client = connect({ auth: { token: tokenExpiringIn(new ObjectId(), 2) } });
        await connected(client);
        const events: string[] = [];
        client.on('token-expired', () => events.push('token-expired'));

        const reason = await nextDisconnect(client);

        expect(events).toEqual(['token-expired']);
        expect(reason).toBe('io server disconnect');
    });
});

describe('the Campaign client', () => {
    const ownerID = new ObjectId();
    let campaignID: string;

    beforeEach(async () => {
        const campaigns = (await getCollection('campaigns'))!;
        await campaigns.deleteMany({});
        const { insertedId } = await campaigns.insertOne({
            name: 'Barrowmaze', system: 'cairn', owner: ownerID, players: [], npcs: [], monsters: [],
        });
        campaignID = insertedId.toString();
    });

    // A socket set up the way Game.svelte (the Campaign screen) sets one up, whose handshake sends whatever `token` holds at each (re)connect.
    // `refresh` stands in for the existing refresh flow.
    const campaignSocket = (token: { current: string }, refresh: () => Promise<boolean>) => {
        const client = connect({ auth: handshakeAuth(() => token.current), autoConnect: false });
        const calls = { refresh: 0, signedOut: 0, notInCampaign: 0 };
        const game = wireCampaignSocket(client, {
            roomID: campaignID,
            refresh: () => { calls.refresh++; return refresh(); },
            onSignedOut: () => { calls.signedOut++; },
            onPasswordChangeRequired: () => {},
            onNotInCampaign: () => { calls.notInCampaign++; },
        });
        return { client, calls, game };
    };

    const inCampaignRoom = async (client: ClientSocket) =>
        (await io.in(campaignID).fetchSockets()).some(socket => socket.id === client.id);

    const until = async (condition: () => Promise<boolean> | boolean) => {
        for (let i = 0; i < 100; i++) {
            if (await condition()) return;
            await new Promise(resolve => setTimeout(resolve, 50));
        }
        throw new Error('condition never held');
    };

    const settle = () => new Promise(resolve => setTimeout(resolve, 200));

    describe('when its socket is disconnected for expiry', () => {
        it("refreshes once, reconnects with the refreshed token and joins its Campaign's room again", async () => {
            const token = { current: tokenExpiringIn(ownerID, 2) };
            const { client, calls } = campaignSocket(token, async () => { token.current = tokenExpiringIn(ownerID, 600); return true; });
            client.connect();
            await until(() => inCampaignRoom(client));
            const firstSocketID = client.id;

            await nextDisconnect(client);
            await until(() => client.connected && client.id !== firstSocketID);
            await until(() => inCampaignRoom(client));

            expect(calls).toEqual({ refresh: 1, signedOut: 0, notInCampaign: 0 });
        });

        it('signs out, and stays disconnected, if the refresh fails', async () => {
            const { client, calls } = campaignSocket({ current: tokenExpiringIn(ownerID, 2) }, async () => false);
            client.connect();
            await until(() => inCampaignRoom(client));

            await nextDisconnect(client);
            await until(() => calls.signedOut > 0);

            expect(calls).toEqual({ refresh: 1, signedOut: 1, notInCampaign: 0 });
            expect(client.connected).toBe(false);
        });
    });

    describe('when a connect is refused with invalid_token', () => {
        it("refreshes, connects with the refreshed token and joins its Campaign's room", async () => {
            const token = { current: tokenExpiringIn(ownerID, -1) };
            const { client, calls } = campaignSocket(token, async () => { token.current = tokenExpiringIn(ownerID, 600); return true; });

            client.connect();
            await until(() => inCampaignRoom(client));

            expect(calls).toEqual({ refresh: 1, signedOut: 0, notInCampaign: 0 });
        });

        it('refreshes only once, then signs out, if the refreshed token is refused too', async () => {
            const { client, calls } = campaignSocket({ current: 'not-a-jwt' }, async () => true);

            client.connect();
            await until(() => calls.signedOut > 0);
            await settle();

            expect(calls).toEqual({ refresh: 1, signedOut: 1, notInCampaign: 0 });
            expect(client.connected).toBe(false);
        });

        it('signs out if the refresh fails', async () => {
            const { client, calls } = campaignSocket({ current: 'not-a-jwt' }, async () => false);

            client.connect();
            await until(() => calls.signedOut > 0);

            expect(calls).toEqual({ refresh: 1, signedOut: 1, notInCampaign: 0 });
            expect(client.connected).toBe(false);
        });
    });

    it('neither refreshes nor reconnects when its Session ends', async () => {
        const { client, calls } = campaignSocket({ current: tokenExpiringIn(ownerID, 600) }, async () => true);
        client.connect();
        await until(() => inCampaignRoom(client));

        io.in(sessionRoom(sessionID.toString())).disconnectSockets(true);
        await nextDisconnect(client);
        await settle();

        expect(calls).toEqual({ refresh: 0, signedOut: 0, notInCampaign: 0 });
        expect(client.connected).toBe(false);
    });

    describe('when a connect is refused with password_change_required', () => {
        it("connects and joins its Campaign's room once the forced Password Change is done", async () => {
            const token = { current: signAccessToken({ _id: ownerID, username: 'owner', mustChangePassword: true }, sessionID) };
            const { client, calls, game } = campaignSocket(token, async () => true);
            const refused = new Promise(resolve => client.once('connect_error', resolve));
            client.connect();
            await refused;

            // as after ChangePassword: a clean token from the refresh, then the flag cleared
            token.current = tokenExpiringIn(ownerID, 600);
            game.passwordChanged();
            await until(() => inCampaignRoom(client));

            expect(calls).toEqual({ refresh: 0, signedOut: 0, notInCampaign: 0 });
        });

        it("does nothing on a Password Change when it was never refused for one", async () => {
            const { client, game } = campaignSocket({ current: tokenExpiringIn(ownerID, 600) }, async () => true);
            client.connect();
            await until(() => inCampaignRoom(client));
            const reconnects = jest.fn();
            client.on('connect', reconnects);

            game.passwordChanged();
            await settle();

            expect(reconnects).not.toHaveBeenCalled();
        });
    });

    describe('once the Campaign is left', () => {
        // connected, and in the room; the client is left with one listener to see whether it ever connects again
        const inRoom = async (refresh: () => Promise<boolean> = async () => true, seconds = 600) => {
            const token = { current: tokenExpiringIn(ownerID, seconds) };
            const socket = campaignSocket(token, refresh);
            socket.client.connect();
            await until(() => inCampaignRoom(socket.client));
            const reconnects = jest.fn();
            socket.client.on('connect', reconnects);
            return { ...socket, token, reconnects };
        };

        it('disconnects when the Campaign screen closes it', async () => {
            const { client, game } = await inRoom();

            game.close();
            await settle();

            expect(client.connected).toBe(false);
            expect(await io.fetchSockets()).toHaveLength(0);
        });

        it('does not connect when the Campaign screen is closed before it connects', async () => {
            const { client, game } = campaignSocket({ current: tokenExpiringIn(ownerID, 600) }, async () => true);

            game.close();
            game.connect();
            await settle();

            expect(client.connected).toBe(false);
        });

        it('does not reconnect when it is closed while refreshing an expired token', async () => {
            let finishRefresh = (_: boolean) => {};
            const { client, calls, game, token, reconnects } = await inRoom(() => new Promise(resolve => { finishRefresh = resolve; }), 2);
            await nextDisconnect(client);
            await until(() => calls.refresh > 0);

            game.close();
            token.current = tokenExpiringIn(ownerID, 600);
            finishRefresh(true);
            await settle();

            expect(reconnects).not.toHaveBeenCalled();
            expect(client.connected).toBe(false);
        });

        it.each<[string, (campaignID: string) => void]>([
            ['the Campaign is deleted', campaignID => announceCampaignRemoval({ kind: 'campaign-deleted', campaignID })],
            ['the Player is kicked', campaignID => announceCampaignRemoval({ kind: 'player-kicked', campaignID, playerID: ownerID.toString() })],
        ])('leaves the Campaign screen and disconnects for good when %s', async (_, remove) => {
            // a kick names the Player; here the one connected stands in for them
            await (await getCollection('campaigns'))!.updateOne({ _id: new ObjectId(campaignID) }, { $set: { players: [{ playerID: ownerID }] } });
            const { client, calls, reconnects } = await inRoom();

            remove(campaignID);
            await until(() => calls.notInCampaign > 0);
            await settle();

            expect(client.connected).toBe(false);
            expect(reconnects).not.toHaveBeenCalled();
            expect(calls).toEqual({ refresh: 0, signedOut: 0, notInCampaign: 1 });
        });

        it("leaves the Campaign screen and disconnects when the server refuses the join", async () => {
            const { client, calls } = campaignSocket({ current: tokenExpiringIn(new ObjectId(), 600) }, async () => true);

            client.connect();
            await until(() => calls.notInCampaign > 0);
            await settle();

            expect(client.connected).toBe(false);
        });
    });
});
