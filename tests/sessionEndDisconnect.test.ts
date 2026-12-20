import bcrypt from 'bcrypt';
import express from 'express';
import { createServer, Server as HttpServer } from 'http';
import { AddressInfo } from 'net';
import { Server } from 'socket.io';
import { io as connectClient, Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { setUpSockets } from '../src/sockets';
import { buildApp, insertUser, makeToken, useTestDB } from './helpers';

useTestDB();

const PASSWORD = 'hunter22';

// The HTTP API and the socket server on one port, as src/index.ts runs them.
let app: express.Express;
let httpServer: HttpServer;
let io: Server;
let url: string;
const clients: ClientSocket[] = [];

beforeAll(async () => {
    app = buildApp();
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

const signIn = async (username = 'player') => {
    const res = await request(app).post('/api/auth/signin')
        .set('User-Agent', 'jest-device')
        .send({ username, password: PASSWORD, salt: '' });
    expect(res.status).toBe(200);
    const cookie = (res.headers['set-cookie'] as unknown as string[]).find(c => c.startsWith('_refresh_token='))!.split(';')[0];
    return { accessToken: <string> res.body.accessToken, cookie };
};

// A game connection for a signed-in Session, connected and ready. Reconnection is on, as in the client.
const connect = async (accessToken: string) => {
    const client = connectClient(url, { transports: ['websocket'], forceNew: true, auth: { token: accessToken } });
    clients.push(client);
    await new Promise<void>((resolve, reject) => {
        client.once('connect', resolve);
        client.once('connect_error', reject);
    });
    return client;
};

// Resolves with the reason once the client is disconnected; rejects if that takes more than 2s.
const disconnection = (client: ClientSocket) => new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('socket was not disconnected')), 2000);
    client.once('disconnect', reason => { clearTimeout(timer); resolve(reason); });
});

// Gives a disconnect that should not happen time to arrive.
const settle = () => new Promise(resolve => setTimeout(resolve, 200));

describe('ending a Session disconnects its sockets', () => {
    beforeEach(async () => {
        await insertUser('player', { password: await bcrypt.hash(PASSWORD, 4) });
    });

    it("signing out disconnects that Session's sockets and leaves the User's other Sessions connected", async () => {
        const laptop = await signIn();
        const phone = await signIn();
        const laptopTab1 = await connect(laptop.accessToken);
        const laptopTab2 = await connect(laptop.accessToken);
        const phoneTab = await connect(phone.accessToken);

        const disconnected = Promise.all([disconnection(laptopTab1), disconnection(laptopTab2)]);
        expect((await request(app).post('/api/auth/signout').set('Cookie', laptop.cookie)).status).toBe(200);

        expect(await disconnected).toEqual(['io server disconnect', 'io server disconnect']);
        await settle();
        expect(phoneTab.connected).toBe(true);
    });
});
