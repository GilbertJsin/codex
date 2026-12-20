import express from 'express';
import { createServer, Server as HttpServer } from 'http';
import { Collection, ObjectId } from 'mongodb';
import { AddressInfo } from 'net';
import { Server } from 'socket.io';
import { io as connectClient, Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { getCollection } from '../src/db/Mongo';
import ownerRoutes from '../src/routes/OwnerRoutes';
import { setUpSockets } from '../src/sockets';
import { buildApp, makeSocketToken, makeToken, useTestDB } from './helpers';

useTestDB();

// The HTTP API, Owner routes included, and the socket server on one port, as src/index.ts runs them.
let app: express.Express;
let httpServer: HttpServer;
let io: Server;
let url: string;
const clients: ClientSocket[] = [];

beforeAll(async () => {
    app = buildApp();
    app.use('/', ownerRoutes);
    httpServer = createServer(app);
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

const ownerID = new ObjectId();
const playerID = new ObjectId();
const otherPlayerID = new ObjectId();
let campaignID: string;
let otherCampaignID: string;

beforeEach(async () => {
    const campaigns = (await getCollection('campaigns'))!;
    await campaigns.deleteMany({});
    const campaign = { system: 'cairn', owner: ownerID, players: [{ playerID }, { playerID: otherPlayerID }], npcs: [], monsters: [] };
    campaignID = (await campaigns.insertOne({ name: 'Barrowmaze', ...campaign })).insertedId.toString();
    otherCampaignID = (await campaigns.insertOne({ name: 'Tomb of the Serpent Kings', ...campaign })).insertedId.toString();
});

const ownerToken = () => makeToken(ownerID, 'owner');

// A connection for the User, connected but in no Campaign's room yet.
const connected = async (userID: ObjectId) => {
    const client = connectClient(url, { transports: ['websocket'], forceNew: true, auth: { token: await makeSocketToken(userID, `user-${userID}`) } });
    clients.push(client);
    await new Promise<void>((resolve, reject) => {
        client.once('connect', resolve);
        client.once('connect_error', reject);
    });
    return client;
};

// A connection for the User, connected and in the given Campaign's room.
const inRoom = async (userID: ObjectId, roomID: string) => {
    const client = await connected(userID);
    expect(await join(client, roomID)).toEqual({ ok: true });
    return client;
};

// Runs `during` as soon as the next database read has its answer, before the reader gets it:
// whatever `during` changes lands while the reader goes on with what it read.
const whileNextReadIsInFlight = (during: () => Promise<unknown>) => {
    const findOne = Collection.prototype.findOne;
    jest.spyOn(Collection.prototype, 'findOne').mockImplementationOnce(async function (this: Collection, ...args: any[]) {
        const answer = await (<any> findOne).apply(this, args);
        await during();
        return answer;
    });
};

const join = (client: ClientSocket, roomID: string) => client.timeout(2000).emitWithAck('join-room', { roomID });

// Resolves with what the client was sent as `event`; rejects if nothing arrives within 2s.
const received = (client: ClientSocket, event: string) => new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${event}`)), 2000);
    client.once(event, data => { clearTimeout(timer); resolve(data); });
});

// Records every `event` the client is sent, to check later that one didn't arrive.
const recorder = (client: ClientSocket, event: string) => {
    const got = jest.fn();
    client.on(event, got);
    return got;
};

const roomsOf = async (client: ClientSocket) => {
    const sockets = await io.fetchSockets();
    return [...sockets.find(s => s.id === client.id)!.rooms];
};

// Gives a message that should not arrive time to arrive.
const settle = () => new Promise(resolve => setTimeout(resolve, 200));

describe("kicking a Player removes their sockets from the Campaign's room", () => {
    const kick = (kickedID: ObjectId, fromCampaignID = campaignID) => request(app).post('/api/kick-player')
        .set('Authorization', `Bearer ${ownerToken()}`)
        .send({ campaignID: fromCampaignID, playerID: kickedID.toString() });

    it("sends kicked-from-campaign to every socket the Player has in the room, and takes them out of it", async () => {
        const tab1 = await inRoom(playerID, campaignID);
        const tab2 = await inRoom(playerID, campaignID);

        const kicked = Promise.all([received(tab1, 'kicked-from-campaign'), received(tab2, 'kicked-from-campaign')]);
        expect((await kick(playerID)).status).toBe(200);

        expect(await kicked).toEqual([{ campaignID }, { campaignID }]);
        expect(await roomsOf(tab1)).not.toContain(campaignID);
        expect(await roomsOf(tab2)).not.toContain(campaignID);
        expect(tab1.connected).toBe(true);
    });

    it("leaves the Campaign Owner, the other Players and the Player's other Campaigns alone", async () => {
        const owner = await inRoom(ownerID, campaignID);
        const otherPlayer = await inRoom(otherPlayerID, campaignID);
        const kickedInOtherCampaign = await inRoom(playerID, otherCampaignID);
        const kickedTab = await inRoom(playerID, campaignID);
        const notices = [owner, otherPlayer, kickedInOtherCampaign].map(client => recorder(client, 'kicked-from-campaign'));

        const kicked = received(kickedTab, 'kicked-from-campaign');
        expect((await kick(playerID)).status).toBe(200);
        await kicked;
        await settle();

        notices.forEach(notice => expect(notice).not.toHaveBeenCalled());
        expect(await roomsOf(owner)).toContain(campaignID);
        expect(await roomsOf(otherPlayer)).toContain(campaignID);
        expect(await roomsOf(kickedInOtherCampaign)).toContain(otherCampaignID);
    });

    it("no longer reaches the kicked Player with the room's messages, and refuses them if they join again", async () => {
        const owner = await inRoom(ownerID, campaignID);
        const kickedTab = await inRoom(playerID, campaignID);
        const kicked = received(kickedTab, 'kicked-from-campaign');
        await kick(playerID);
        await kicked;

        const roomMessages = recorder(kickedTab, 'chat-message');
        const ownerHears = received(owner, 'chat-message');
        const otherPlayer = await inRoom(otherPlayerID, campaignID);
        otherPlayer.emit('chat-message', { senderInfo: {}, messageText: 'hello', gameID: campaignID, messageMode: 0 });
        await ownerHears;
        await settle();
        expect(roomMessages).not.toHaveBeenCalled();

        expect(await join(kickedTab, campaignID)).toEqual({ ok: false, code: 'not_in_campaign' });
        expect(await roomsOf(kickedTab)).not.toContain(campaignID);
        expect(owner.connected).toBe(true);
    });
});

describe("a kick whose sockets can't be looked up", () => {
    afterEach(() => jest.restoreAllMocks());

    it("still kicks the Player, and leaves no unhandled rejection behind", async () => {
        const unhandled = jest.fn();
        process.on('unhandledRejection', unhandled);
        try {
            jest.spyOn(io, 'in').mockReturnValueOnce(<any> { fetchSockets: () => Promise.reject(new Error('adapter unavailable')) });

            const res = await request(app).post('/api/kick-player')
                .set('Authorization', `Bearer ${ownerToken()}`)
                .send({ campaignID, playerID: playerID.toString() });
            await settle();

            expect(res.status).toBe(200);
            expect(unhandled).not.toHaveBeenCalled();
        } finally {
            process.off('unhandledRejection', unhandled);
        }
    });
});

describe("a removal that lands while a socket is joining", () => {
    afterEach(() => jest.restoreAllMocks());

    it("leaves a Player kicked during their join out of the room, and refuses the join", async () => {
        const player = await connected(playerID);
        whileNextReadIsInFlight(() => request(app).post('/api/kick-player')
            .set('Authorization', `Bearer ${ownerToken()}`)
            .send({ campaignID, playerID: playerID.toString() }));

        expect(await join(player, campaignID)).toEqual({ ok: false, code: 'not_in_campaign' });
        await settle();
        expect(await roomsOf(player)).not.toContain(campaignID);
    });

    it("leaves a socket out of the room of a Campaign deleted during its join, and refuses the join", async () => {
        const owner = await connected(ownerID);
        whileNextReadIsInFlight(() => request(app).post('/api/delete-campaign')
            .set('Authorization', `Bearer ${ownerToken()}`)
            .send({ campaignID }));

        expect(await join(owner, campaignID)).toEqual({ ok: false, code: 'not_in_campaign' });
        await settle();
        expect(await roomsOf(owner)).not.toContain(campaignID);
    });
});

describe("deleting a Campaign removes every socket from its room", () => {
    const deleteCampaign = (id = campaignID) => request(app).post('/api/delete-campaign')
        .set('Authorization', `Bearer ${ownerToken()}`)
        .send({ campaignID: id });

    it("sends campaign-deleted to the Campaign Owner and every Player in the room, and takes them all out of it", async () => {
        const owner = await inRoom(ownerID, campaignID);
        const player = await inRoom(playerID, campaignID);
        const otherPlayer = await inRoom(otherPlayerID, campaignID);

        const deleted = Promise.all([owner, player, otherPlayer].map(client => received(client, 'campaign-deleted')));
        expect((await deleteCampaign()).status).toBe(200);

        expect(await deleted).toEqual([{ campaignID }, { campaignID }, { campaignID }]);
        for (const client of [owner, player, otherPlayer]) {
            expect(await roomsOf(client)).not.toContain(campaignID);
            expect(client.connected).toBe(true);
        }
    });

    it("leaves the rooms of other Campaigns alone, and refuses anyone who tries to join the deleted one", async () => {
        const player = await inRoom(playerID, campaignID);
        const inOtherCampaign = await inRoom(otherPlayerID, otherCampaignID);
        const otherNotice = recorder(inOtherCampaign, 'campaign-deleted');

        const deleted = received(player, 'campaign-deleted');
        expect((await deleteCampaign()).status).toBe(200);
        await deleted;
        await settle();

        expect(otherNotice).not.toHaveBeenCalled();
        expect(await roomsOf(inOtherCampaign)).toContain(otherCampaignID);
        expect(await join(player, campaignID)).toEqual({ ok: false, code: 'not_in_campaign' });
    });
});
