import { createServer, Server as HttpServer } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { Server } from 'socket.io';
import { io as connectClient, ManagerOptions, Socket as ClientSocket, SocketOptions } from 'socket.io-client';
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
