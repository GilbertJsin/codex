import express from 'express';
import { createServer, Server as HttpServer } from 'http';
import { Collection, Document, ObjectId } from 'mongodb';
import { AddressInfo } from 'net';
import { Server } from 'socket.io';
import { io as connectClient, ManagerOptions, Socket as ClientSocket, SocketOptions } from 'socket.io-client';
import request from 'supertest';
import { getCollection } from '../src/db/Mongo';
import ownerRoutes from '../src/routes/OwnerRoutes';
import { setUpSockets } from '../src/sockets';
import { buildApp, makeSocketToken, makeToken } from './helpers';

// For the tests of the table events: the HTTP API and the socket server on one port, as src/index.ts runs them,
// with a fresh Campaign and two maps before each test. Call after useTestDB().
export const useTableServer = () => {
    const ownerID = new ObjectId();
    const playerID = new ObjectId();
    const clients: ClientSocket[] = [];
    const server = {
        app: <express.Express> <unknown> undefined, io: <Server> <unknown> undefined,
        ownerID, playerID, campaignID: '', otherCampaignID: '', crypt: '', tower: '',
    };
    let httpServer: HttpServer;
    let url: string;

    beforeAll(async () => {
        server.app = buildApp();
        server.app.use('/', ownerRoutes);
        httpServer = createServer(server.app);
        server.io = new Server(httpServer);
        setUpSockets(server.io);
        await new Promise<void>(resolve => httpServer.listen(0, resolve));
        url = `http://localhost:${(httpServer.address() as AddressInfo).port}`;
    });

    afterEach(() => {
        clients.splice(0).forEach(client => client.disconnect());
    });

    afterAll(async () => {
        server.io.close();
        await new Promise(resolve => httpServer.close(resolve));
    });

    const insertMap = async (campaignID: string, name: string) =>
        (await (await getCollection('maps'))!.insertOne({
            campaignID: new ObjectId(campaignID), name, kind: 'to-scale', width: 30, height: 20, format: 'png', revision: `revision-of-${name}`,
        })).insertedId.toString();

    beforeEach(async () => {
        const campaigns = <Collection<Document>> await getCollection('campaigns');
        await campaigns.deleteMany({});
        await (await getCollection('maps'))!.deleteMany({});
        const campaign = { system: 'D&D 5E', owner: ownerID, players: [{ playerID }], npcs: [], monsters: [] };
        server.campaignID = (await campaigns.insertOne({ name: 'Vault', ...campaign })).insertedId.toString();
        server.otherCampaignID = (await campaigns.insertOne({ name: 'Keep', ...campaign })).insertedId.toString();
        server.crypt = await insertMap(server.campaignID, 'crypt');
        server.tower = await insertMap(server.campaignID, 'tower');
    });

    const createClient = (options: Partial<ManagerOptions & SocketOptions>) => {
        const client = connectClient(url, { transports: ['websocket'], forceNew: true, ...options });
        clients.push(client);
        return client;
    };

    // A connection for the User, on no channel yet.
    const connected = async (userID: ObjectId, sessionID?: ObjectId) => {
        const client = createClient({ auth: { token: await makeSocketToken(userID, `user-${userID}`, sessionID) } });
        await new Promise<void>((resolve, reject) => {
            client.once('connect', resolve);
            client.once('connect_error', reject);
        });
        return client;
    };

    const ask = (client: ClientSocket, event: string, data: unknown = {}) => client.timeout(2000).emitWithAck(event, data);

    // A connection for the User on one of the Campaign's channels, and every fact it is sent from then on.
    const joined = async (userID: ObjectId, channel: string, campaignID = server.campaignID) => {
        const client = await connected(userID);
        const facts: [string, any][] = [];
        client.onAny((event, fact) => { facts.push([event, fact]); });
        expect(await ask(client, 'join-table', { campaignID, channel })).toEqual({ ok: true });
        return { client, facts, ask: (event: string, data?: unknown) => ask(client, event, data) };
    };

    const asOwner = (req: request.Test) => req.set('Authorization', `Bearer ${makeToken(ownerID, 'owner')}`);

    return Object.assign(server, {
        createClient, connected, ask, joined, insertMap,
        deleteCampaign: () => asOwner(request(server.app).post('/api/delete-campaign')).send({ campaignID: server.campaignID }),
        kickPlayer: () => asOwner(request(server.app).post('/api/kick-player')).send({ campaignID: server.campaignID, playerID: playerID.toString() }),
        renameMap: (mapID: string, name: string) => asOwner(request(server.app).patch(`/api/table/${server.campaignID}/maps/${mapID}`)).send({ name }),
        changeMapKind: (mapID: string, kind: string) => asOwner(request(server.app).patch(`/api/table/${server.campaignID}/maps/${mapID}`)).send({ kind }),
        listMaps: () => asOwner(request(server.app).get(`/api/table/${server.campaignID}/maps`)),
        deleteMap: (mapID: string) => asOwner(request(server.app).delete(`/api/table/${server.campaignID}/maps/${mapID}`)),
    });
};

// Gives a message that should not arrive time to arrive.
export const settle = () => new Promise(resolve => setTimeout(resolve, 200));

export const until = async (condition: () => Promise<boolean> | boolean) => {
    for (let i = 0; i < 100; i++) {
        if (await condition()) return;
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error('condition never held');
};
