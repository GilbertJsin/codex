import { createServer, Server as HttpServer } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { Server } from 'socket.io';
import { io as connectClient, ManagerOptions, Socket as ClientSocket, SocketOptions } from 'socket.io-client';
import { handshakeAuth, wireGameSocket } from '../src/client/src/socketAuth';
import { getCollection } from '../src/db/Mongo';
import { setUpSockets } from '../src/sockets';
import { signingKeys } from '../src/util/signingKeys';
import { useTestDB } from './helpers';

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

// An access token like signAccessToken's, but one that expires `seconds` from now rather than in 600 s.
const tokenExpiringIn = (userID: ObjectId, seconds: number, sessionID = new ObjectId()) => jwt.sign(
    { sub: userID.toString(), preferred_username: `user-${userID}`, iss: 'https://codex.test', aud: 'codex', sid: sessionID.toString(), exp: Math.floor(Date.now() / 1000) + seconds },
    signingKeys().current.privateKey,
    { algorithm: 'RS256', keyid: signingKeys().current.kid },
);

describe('a socket whose access token expires', () => {
    it("is told token-expired, then disconnected by the server, once the token's exp passes", async () => {
        const client = connect({ auth: { token: tokenExpiringIn(new ObjectId(), 1) } });
        await connected(client);
        const events: string[] = [];
        client.on('token-expired', () => events.push('token-expired'));

        const reason = await nextDisconnect(client);

        expect(events).toEqual(['token-expired']);
        expect(reason).toBe('io server disconnect');
    });
});

describe('the game client, when its socket is disconnected for expiry', () => {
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

    // A socket set up the way Game.svelte sets one up, whose access token is whatever `token` holds at each (re)connect.
    const gameSocket = (token: { current: string }, deps: Partial<Parameters<typeof wireGameSocket>[1]> = {}) => {
        const client = connect({ auth: handshakeAuth(() => token.current), autoConnect: false });
        const calls = { refresh: 0, signedOut: 0 };
        wireGameSocket(client, {
            roomID: campaignID,
            refresh: async () => { calls.refresh++; return true; },
            onSignedOut: () => { calls.signedOut++; },
            onPasswordChangeRequired: () => {},
            onNotInCampaign: () => {},
            ...deps,
        });
        return { client, calls };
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

    it("refreshes once, reconnects with the refreshed token and joins its Campaign's room again", async () => {
        const token = { current: tokenExpiringIn(ownerID, 1) };
        const { client, calls } = gameSocket(token, {
            refresh: async () => { calls.refresh++; token.current = tokenExpiringIn(ownerID, 600); return true; },
        });
        client.connect();
        await until(() => inCampaignRoom(client));
        const firstSocketID = client.id;

        await nextDisconnect(client);
        await until(() => client.connected && client.id !== firstSocketID);
        await until(() => inCampaignRoom(client));

        expect(calls).toEqual({ refresh: 1, signedOut: 0 });
    });
});
