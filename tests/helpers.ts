import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { Collection, Document, ObjectId } from 'mongodb';
import { closeConnection, getCollection, setUpDB } from '../src/db/Mongo';
import routes from '../src/routes/Routes';
import adminRoutes from '../src/routes/AdminRoutes';
import userRoutes from '../src/routes/UserRoutes';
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

// Verifies an access token the way Torchlit would: RS256 against Codex's current public key, from Codex's issuer.
export const verifyAccessToken = (token: string) =>
    <jwt.JwtPayload> jwt.verify(token, signingKeys().current.publicKey, { algorithms: ['RS256'], issuer: 'https://codex.test', audience: 'codex' });

export const buildApp = () => {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/', routes);
    app.use('/', userRoutes);
    app.use('/', adminRoutes);
    return app;
};
