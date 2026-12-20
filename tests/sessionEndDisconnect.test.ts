import bcrypt from 'bcrypt';
import express from 'express';
import { createServer, Server as HttpServer } from 'http';
import { AddressInfo } from 'net';
import { Server } from 'socket.io';
import { io as connectClient, Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { setUpSockets } from '../src/sockets';
import { buildApp, insertUser, makeToken, useTestDB, usersCollection } from './helpers';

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

    it("signing out everywhere disconnects every Session's sockets, and no one else's", async () => {
        await insertUser('someone-else', { password: await bcrypt.hash(PASSWORD, 4) });
        const laptop = await signIn();
        const phone = await signIn();
        const laptopTab = await connect(laptop.accessToken);
        const phoneTab = await connect(phone.accessToken);
        const otherUsersTab = await connect((await signIn('someone-else')).accessToken);

        const disconnected = Promise.all([disconnection(laptopTab), disconnection(phoneTab)]);
        expect((await request(app).post('/api/auth/signout-all').set('Authorization', `Bearer ${laptop.accessToken}`)).status).toBe(200);

        expect(await disconnected).toEqual(['io server disconnect', 'io server disconnect']);
        await settle();
        expect(otherUsersTab.connected).toBe(true);
    });

    it('a Password Change disconnects the other Sessions and keeps the sockets of the Session that made it', async () => {
        const laptop = await signIn();
        const phone = await signIn();
        const laptopTab = await connect(laptop.accessToken);
        const phoneTab = await connect(phone.accessToken);

        const disconnected = disconnection(phoneTab);
        const res = await request(app).post('/api/auth/change-password')
            .set('Authorization', `Bearer ${laptop.accessToken}`)
            .send({ currentPassword: PASSWORD, newPassword: 'correct-horse' });
        expect(res.status).toBe(204);

        expect(await disconnected).toBe('io server disconnect');
        await settle();
        expect(laptopTab.connected).toBe(true);
    });

    it("a Password Reset disconnects every Session's sockets", async () => {
        const adminID = await insertUser('EvasiveJsin', { isAdmin: true });
        const playerID = (await (await usersCollection()).findOne({ username: 'player' }))!._id;
        const laptopTab = await connect((await signIn()).accessToken);
        const phoneTab = await connect((await signIn()).accessToken);

        const disconnected = Promise.all([disconnection(laptopTab), disconnection(phoneTab)]);
        const res = await request(app).post(`/api/admin/users/${playerID}/reset-password`)
            .set('Authorization', `Bearer ${makeToken(adminID, 'EvasiveJsin')}`)
            .send({ temporaryPassword: 'temporary-pass' });
        expect(res.status).toBe(204);

        expect(await disconnected).toEqual(['io server disconnect', 'io server disconnect']);
    });

    it("refuses that Session's access token with invalid_token if it connects again after signing out", async () => {
        const laptop = await signIn();
        await request(app).post('/api/auth/signout').set('Cookie', laptop.cookie);

        await expect(connect(laptop.accessToken)).rejects.toMatchObject({ data: { code: 'invalid_token' } });
    });

    it('the client does not try to reconnect after its Session ends', async () => {
        const laptop = await signIn();
        const tab = await connect(laptop.accessToken);
        const reconnectAttempts = jest.fn();
        tab.io.on('reconnect_attempt', reconnectAttempts);

        const disconnected = disconnection(tab);
        await request(app).post('/api/auth/signout').set('Cookie', laptop.cookie);
        await disconnected;

        // past socket.io-client's longest first reconnection delay (1s, randomised by up to 50%)
        await new Promise(resolve => setTimeout(resolve, 1600));
        expect(reconnectAttempts).not.toHaveBeenCalled();
        expect(tab.connected).toBe(false);
    });
});
