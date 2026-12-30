import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { Collection, Document, ObjectId } from 'mongodb';
import { closeConnection, getCollection, setUpDB } from '../src/db/Mongo';
import routes from '../src/routes/Routes';
import adminRoutes from '../src/routes/AdminRoutes';
import userRoutes from '../src/routes/UserRoutes';
import oauthRoutes from '../src/routes/OAuthRoutes';
import tableRoutes from '../src/routes/TableRoutes';
import { signAccessToken } from '../src/util/accessToken';
import { signingKeys } from '../src/util/signingKeys';

let mongod: MongoMemoryServer;

// Call at the top of each test file: starts an in-memory MongoDB and runs the real setUpDB().
export const useTestDB = () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGO_URL = mongod.getUri();
        await setUpDB();
    });

    beforeEach(async () => {
        await (await usersCollection()).deleteMany({});
        await (await getCollection('sessions'))!.deleteMany({});
        await (await getCollection('authCodes'))!.deleteMany({});
    });

    afterAll(async () => {
        await closeConnection();
        await mongod.stop();
    });
};

export const usersCollection = async () => <Collection<Document>> await getCollection('users');

export const insertUser = async (username: string, extra: Document = {}) => {
    const users = await usersCollection();
    const { insertedId } = await users.insertOne({
        username,
        password: 'hashed',
        settings: { pfpID: 'cat', pfpColor: '#000000' },
        campaigns: [],
        characters: [],
        ...extra,
    });
    return insertedId;
};

// Signs the way SignInController does, with the keys in the test's KEYS_DIR.
export const makeToken = (_id: ObjectId, username: string, sessionId: ObjectId = new ObjectId()) =>
    signAccessToken({ _id, username }, sessionId);

// Stores a Session for the User with this id, as signing in would. The socket handshake refuses a token whose Session is gone.
export const insertSession = async (userId: ObjectId, sessionId: ObjectId = new ObjectId()) => {
    const now = new Date();
    await (await getCollection('sessions'))!.insertOne({
        _id: sessionId, userId, tokenHash: `hash-${sessionId}`, previousTokenHash: null, rotatedAt: null,
        createdAt: now, lastUsedAt: now, expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000), userAgent: 'jest',
    });
    return sessionId;
};

// An access token for a socket: like makeToken, but for a Session that exists.
export const makeSocketToken = async (_id: ObjectId, username: string, sessionId?: ObjectId) =>
    makeToken(_id, username, await insertSession(_id, sessionId));

// Verifies an access token the way Torchlit would: RS256 against Codex's current public key, from Codex's issuer.
export const verifyAccessToken = (token: string) =>
    <jwt.JwtPayload> jwt.verify(token, signingKeys().current.publicKey, { algorithms: ['RS256'], issuer: 'https://codex.test', audience: 'codex' });

export const buildApp = () => {
    const app = express();
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    app.use(cookieParser());
    app.use('/', routes);
    app.use('/', userRoutes);
    app.use('/', adminRoutes);
    app.use('/', oauthRoutes);
    app.use('/', tableRoutes);
    return app;
};
