import request from 'supertest';
import { Collection, MongoNetworkError } from 'mongodb';
import { buildApp, insertUser, useTestDB, usersCollection } from './helpers';

useTestDB();

// these tests sign up while Users already exist
process.env.ALLOW_SIGNUP = 'true';

describe('POST /api/auth/signup', () => {
    it('creates new users with isAdmin: false once a User exists', async () => {
        await insertUser('EvasiveJsin', { isAdmin: true });

        const res = await request(buildApp())
            .post('/api/auth/signup')
            .send({ username: 'newbie', password: 'hunter22', salt: '' });

        expect(res.status).toBe(201);
        const user = await (await usersCollection()).findOne({ username: 'newbie' });
        expect(user?.isAdmin).toBe(false);
    });

    it('refuses a password shorter than 8 characters and creates no user', async () => {
        const res = await request(buildApp())
            .post('/api/auth/signup')
            .send({ username: 'shorty', password: 'hunter2', salt: '' });

        expect(res.status).toBe(400);
        expect(res.text).toBe('Password must be at least 8 characters');
        expect(await (await usersCollection()).countDocuments({ username: 'shorty' })).toBe(0);
    });
});

describe('username uniqueness', () => {
    it('has a unique index on username', async () => {
        const indexes = await (await usersCollection()).indexes();
        expect(indexes).toEqual(expect.arrayContaining([
            expect.objectContaining({ key: { username: 1 }, unique: true }),
        ]));
    });

    it('refuses a second signup with the same username', async () => {
        const app = buildApp();
        const body = { username: 'EvasiveJsin', password: 'hunter22', salt: '' };

        expect((await request(app).post('/api/auth/signup').send(body)).status).toBe(201);
        expect((await request(app).post('/api/auth/signup').send(body)).status).toBe(409);
        expect(await (await usersCollection()).countDocuments({ username: 'EvasiveJsin' })).toBe(1);
    });

    it('refuses a signup whose username differs from an existing one only by case', async () => {
        const app = buildApp();

        expect((await request(app).post('/api/auth/signup').send({ username: 'EvasiveJsin', password: 'hunter22', salt: '' })).status).toBe(201);
        expect((await request(app).post('/api/auth/signup').send({ username: 'evasivejsin', password: 'hunter22', salt: '' })).status).toBe(409);
        expect(await (await usersCollection()).countDocuments({ username: 'evasivejsin' })).toBe(0);
    });

    it('stores the username as typed', async () => {
        await request(buildApp()).post('/api/auth/signup').send({ username: 'EvasiveJsin', password: 'hunter22', salt: '' });

        expect(await (await usersCollection()).countDocuments({ username: 'EvasiveJsin' })).toBe(1);
    });
});

// Stands in for the driver losing its connection to MongoDB mid-request.
const failWithNetworkError = async (): Promise<never> => { throw new MongoNetworkError('connection lost'); };

describe('Sign-up when the database fails', () => {
    afterEach(() => jest.restoreAllMocks());

    it('returns 500, not 409, when inserting the User fails for another reason than a taken name', async () => {
        jest.spyOn(Collection.prototype, 'insertOne').mockImplementationOnce(failWithNetworkError);

        const res = await request(buildApp())
            .post('/api/auth/signup')
            .send({ username: 'newbie', password: 'hunter22', salt: '' });

        expect(res.status).toBe(500);
    });

    it('returns 500 when checking whether the instance is empty fails', async () => {
        jest.spyOn(Collection.prototype, 'countDocuments').mockImplementationOnce(failWithNetworkError);

        const res = await request(buildApp())
            .post('/api/auth/signup')
            .send({ username: 'newbie', password: 'hunter22', salt: '' });

        expect(res.status).toBe(500);
    });
});
