import bcrypt from 'bcrypt';
import request from 'supertest';
import logger from '../src/logger';
import { ensureUsernameIndex, getDb } from '../src/db/Mongo';
import { buildApp, insertUser, useTestDB, usersCollection } from './helpers';

useTestDB();

// these tests sign up while Users already exist
process.env.ALLOW_SIGNUP = 'true';

const signUp = (username: string) =>
    request(buildApp()).post('/api/auth/signup').send({ username, password: 'hunter22', salt: '' });

const signIn = (username: string, password: string) =>
    request(buildApp()).post('/api/auth/signin').send({ username, password, salt: '' });

// Puts the users collection back to how databases looked before #27: a case-sensitive unique index.
const useOldIndex = async () => {
    const users = await usersCollection();
    await users.dropIndexes();
    await users.createIndex({ username: 1 }, { unique: true });
};

describe('ensureUsernameIndex on an existing database', () => {
    afterEach(() => jest.restoreAllMocks());

    afterAll(async () => {
        await (await usersCollection()).deleteMany({});
        await (await usersCollection()).dropIndexes();
        await ensureUsernameIndex(await getDb(process.env.MONGO_INITDB_DATABASE));
    });

    it('replaces the case-sensitive index when no names clash', async () => {
        await useOldIndex();
        await insertUser('EvasiveJsin');

        await ensureUsernameIndex(await getDb(process.env.MONGO_INITDB_DATABASE));

        expect((await signUp('evasivejsin')).status).toBe(409);
    });

    it('keeps the old index and logs the clashing names when names differ only by case', async () => {
        const error = jest.spyOn(logger, 'error');
        await useOldIndex();
        await insertUser('EvasiveJsin');
        await insertUser('evasivejsin');
        await insertUser('player');

        await expect(ensureUsernameIndex(await getDb(process.env.MONGO_INITDB_DATABASE))).resolves.toBeUndefined();

        expect(error).toHaveBeenCalledWith(
            { clashes: [['EvasiveJsin', 'evasivejsin']] },
            expect.stringContaining('differ only by case'),
        );
        expect((await signUp('player')).status).toBe(409);
        expect((await signUp('Player')).status).toBe(201);
    });

    it('lets each of two Users whose names differ only by case sign in with their own name', async () => {
        await useOldIndex();
        await insertUser('EvasiveJsin', { password: await bcrypt.hash('upper-password', 10) });
        await insertUser('evasivejsin', { password: await bcrypt.hash('lower-password', 10) });
        await ensureUsernameIndex(await getDb(process.env.MONGO_INITDB_DATABASE));

        expect((await signIn('EvasiveJsin', 'upper-password')).status).toBe(200);
        expect((await signIn('evasivejsin', 'lower-password')).status).toBe(200);
    });
});
