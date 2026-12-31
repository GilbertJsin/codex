import { createServer, Server as HttpServer } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { Collection, ObjectId } from 'mongodb';
import { Server } from 'socket.io';
import { io as connectClient, ManagerOptions, Socket as ClientSocket, SocketOptions } from 'socket.io-client';
import { sessionRoom, setUpSockets, userRoom } from '../src/sockets';
import { signAccessToken } from '../src/util/accessToken';
import { signingKeys } from '../src/util/signingKeys';
import { getCollection } from '../src/db/Mongo';
import logger from '../src/logger';
import { insertSession, makeSocketToken, makeToken, useTestDB } from './helpers';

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

type ConnectOptions = Partial<ManagerOptions & SocketOptions>;

const connect = (options: ConnectOptions = {}) => {
    const client = connectClient(url, { transports: ['websocket'], reconnection: false, forceNew: true, ...options });
    clients.push(client);
    return client;
};

// Resolves once the handshake is settled: 'connected', or the connect_error the server refused it with.
const outcome = (client: ClientSocket) => new Promise<{ connected: true } | { connected: false, error: Error & { data?: any } }>(resolve => {
    client.on('connect', () => resolve({ connected: true }));
    client.on('connect_error', error => resolve({ connected: false, error }));
});

const refusalCode = async (client: ClientSocket) => {
    const result = await outcome(client);
    if (result.connected) throw new Error('expected the connection to be refused');
    return result.error.data?.code;
};

const serverSocketFor = async (client: ClientSocket) =>
    (await io.fetchSockets()).find(socket => socket.id === client.id)!;

const userID = new ObjectId();
const sessionID = new ObjectId();
const validToken = () => makeToken(userID, 'EvasiveJsin', sessionID);

// the Session the valid token was issued to; each test starts with an empty sessions collection
beforeEach(async () => {
    await insertSession(userID, sessionID);
});

describe('socket authentication', () => {
    it('accepts a valid access token in the handshake auth and keeps its User on socket.data', async () => {
        const client = connect({ auth: { token: validToken() } });

        expect(await outcome(client)).toEqual({ connected: true });
        const socket = await serverSocketFor(client);
        expect(socket.data.user).toEqual({ _id: userID, username: 'EvasiveJsin', sid: sessionID.toString() });
    });

    const signedWith = (claims: object, options: jwt.SignOptions = { expiresIn: '600s' }) =>
        jwt.sign(claims, signingKeys().current.privateKey, { algorithm: 'RS256', keyid: signingKeys().current.kid, ...options });
    const claims = () => ({ sub: userID.toString(), preferred_username: 'EvasiveJsin', iss: 'https://codex.test', aud: 'codex', sid: sessionID.toString() });

    it.each<[string, () => ConnectOptions]>([
        ['no token', () => ({})],
        ['a token that is not a JWT', () => ({ auth: { token: 'not-a-jwt' } })],
        ['a token that is not a string', () => ({ auth: { token: 42 } })],
        ['the token in the query string instead of auth', () => ({ query: { token: validToken() } })],
    ])('refuses %s with invalid_token', async (_, options) => {
        expect(await refusalCode(connect(options()))).toBe('invalid_token');
        expect(await io.fetchSockets()).toHaveLength(0);
    });

    it.each<[string, () => string]>([
        ['has ended (signed out, or revoked by a password change or reset)', () => makeToken(userID, 'EvasiveJsin', new ObjectId())],
        ['is not a Session id at all', () => signedWith({ ...claims(), sid: 'not-an-object-id' })],
    ])('refuses a token whose Session %s with invalid_token', async (_, token) => {
        expect(await refusalCode(connect({ auth: { token: token() } }))).toBe('invalid_token');
        expect(await io.fetchSockets()).toHaveLength(0);
    });

    it('refuses a User who holds a Temporary Password with password_change_required', async () => {
        const token = signAccessToken({ _id: userID, username: 'EvasiveJsin', mustChangePassword: true }, sessionID);

        expect(await refusalCode(connect({ auth: { token } }))).toBe('password_change_required');
        expect(await io.fetchSockets()).toHaveLength(0);
    });
});

describe('socket rooms', () => {
    const idsIn = async (room: string) => (await io.in(room).fetchSockets()).map(socket => socket.id).sort();

    it("puts each socket in its User's room and its Session's room", async () => {
        const otherSessionID = new ObjectId();
        const laptop = connect({ auth: { token: validToken() } });
        const phone = connect({ auth: { token: await makeSocketToken(userID, 'EvasiveJsin', otherSessionID) } });
        const someoneElse = connect({ auth: { token: await makeSocketToken(new ObjectId(), 'someone-else') } });
        await Promise.all([laptop, phone, someoneElse].map(outcome));

        expect(await idsIn(userRoom(userID))).toEqual([laptop.id, phone.id].sort());
        expect(await idsIn(sessionRoom(sessionID.toString()))).toEqual([laptop.id]);
        expect(await idsIn(sessionRoom(otherSessionID.toString()))).toEqual([phone.id]);
    });
});

describe('joining a Campaign room', () => {
    const ownerID = new ObjectId();
    const playerID = new ObjectId();
    let campaignID: string;

    beforeEach(async () => {
        const campaigns = (await getCollection('campaigns'))!;
        await campaigns.deleteMany({});
        const { insertedId } = await campaigns.insertOne({
            name: 'Barrowmaze', system: 'cairn', owner: ownerID,
            players: [{ playerID }], npcs: [], monsters: [],
        });
        campaignID = insertedId.toString();
    });

    const connected = async (_id: ObjectId) => {
        const client = connect({ auth: { token: await makeSocketToken(_id, `user-${_id}`) } });
        expect(await outcome(client)).toEqual({ connected: true });
        return client;
    };

    const join = (client: ClientSocket, data: object) =>
        client.timeout(5000).emitWithAck('join-room', data);

    const roomsOf = async (client: ClientSocket) => [...(await serverSocketFor(client)).rooms];

    it("lets the Campaign Owner join their Campaign's room", async () => {
        const owner = await connected(ownerID);

        expect(await join(owner, { roomID: campaignID })).toEqual({ ok: true });
        expect(await roomsOf(owner)).toContain(campaignID);
    });

    it("refuses a User who is neither the Campaign Owner nor a Player with not_in_campaign, and leaves them connected", async () => {
        const stranger = await connected(new ObjectId());

        expect(await join(stranger, { roomID: campaignID })).toEqual({ ok: false, code: 'not_in_campaign' });
        expect(await roomsOf(stranger)).not.toContain(campaignID);
        expect(stranger.connected).toBe(true);
    });

    it("lets one of the Campaign's Players join its room", async () => {
        const player = await connected(playerID);

        expect(await join(player, { roomID: campaignID })).toEqual({ ok: true });
        expect(await roomsOf(player)).toContain(campaignID);
    });

    it.each<[string, () => object]>([
        ['an unknown Campaign id', () => ({ roomID: new ObjectId().toString() })],
        ['a malformed Campaign id', () => ({ roomID: 'not-an-object-id' })],
        ['a Campaign id that is not a string', () => ({ roomID: { $ne: null } })],
        ['no Campaign id', () => ({})],
    ])('refuses %s with not_in_campaign, and leaves the socket connected', async (_, data) => {
        const owner = await connected(ownerID);

        expect(await join(owner, data())).toEqual({ ok: false, code: 'not_in_campaign' });
        expect(await roomsOf(owner)).toEqual([owner.id, userRoom(ownerID), expect.stringMatching(/^session:/)]);
        expect(owner.connected).toBe(true);
    });

    it('stays connected when join-room is sent without an acknowledgement callback', async () => {
        const stranger = await connected(new ObjectId());

        stranger.emit('join-room', { roomID: campaignID });

        expect(await join(stranger, { roomID: campaignID })).toEqual({ ok: false, code: 'not_in_campaign' });
        expect(stranger.connected).toBe(true);
    });

    describe('while the database is failing', () => {
        afterEach(() => jest.restoreAllMocks());

        // Fails one read of a Campaign, counted from 1, and lets every other read through.
        const failCampaignRead = (nth: number) => {
            const findOne = Collection.prototype.findOne;
            let reads = 0;
            jest.spyOn(Collection.prototype, 'findOne').mockImplementation(async function (this: Collection, ...args: any[]) {
                if (this.collectionName === 'campaigns' && ++reads === nth) throw new Error('database unavailable');
                return (<any> findOne).apply(this, args);
            });
        };

        it("answers failed when the Campaign can't be read, logs it, and lets the same socket join later", async () => {
            const owner = await connected(ownerID);
            const logged = jest.spyOn(logger, 'error');
            failCampaignRead(1);

            expect(await join(owner, { roomID: campaignID })).toEqual({ ok: false, code: 'failed' });

            expect(await roomsOf(owner)).not.toContain(campaignID);
            expect(logged).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(Error), userID: ownerID.toString() }), expect.stringContaining('join'));
            expect(await join(owner, { roomID: campaignID })).toEqual({ ok: true });
        });

        it("answers failed and takes the socket back out when the Campaign can't be read again after it joined", async () => {
            const owner = await connected(ownerID);
            const logged = jest.spyOn(logger, 'error');
            failCampaignRead(2);

            expect(await join(owner, { roomID: campaignID })).toEqual({ ok: false, code: 'failed' });

            expect(await roomsOf(owner)).not.toContain(campaignID);
            expect(logged).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(Error), userID: ownerID.toString() }), expect.stringContaining('join'));
            expect(await join(owner, { roomID: campaignID })).toEqual({ ok: true });
        });

        it("answers failed and takes out a socket that was already in the room when it joins again", async () => {
            const owner = await connected(ownerID);
            expect(await join(owner, { roomID: campaignID })).toEqual({ ok: true });
            failCampaignRead(1);

            expect(await join(owner, { roomID: campaignID })).toEqual({ ok: false, code: 'failed' });

            expect(await roomsOf(owner)).not.toContain(campaignID);
        });
    });
});
