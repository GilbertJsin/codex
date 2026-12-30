import request from 'supertest';
import { Collection, Document, ObjectId } from 'mongodb';
import { getCollection } from '../src/db/Mongo';
import { signAccessToken, TORCHLIT_AUDIENCE } from '../src/util/accessToken';
import { buildApp, insertUser, makeToken, useTestDB } from './helpers';

useTestDB();

const app = buildApp();

const getTable = (campaignId: string, token?: string) => {
    const req = request(app).get(`/api/table/${campaignId}`);
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
};

let ownerId: ObjectId;
let playerId: ObjectId;
let strangerId: ObjectId;
let campaignId: string;

beforeEach(async () => {
    const campaigns = <Collection<Document>> await getCollection('campaigns');
    await campaigns.deleteMany({});
    ownerId = await insertUser('owner');
    playerId = await insertUser('player');
    strangerId = await insertUser('stranger');
    const { insertedId } = await campaigns.insertOne({
        name: 'Vault', system: 'D&D 5E', owner: ownerId, players: [{ playerID: playerId }], npcs: [], monsters: [],
    });
    campaignId = insertedId.toString();
});

describe('GET /api/table/:campaignID', () => {
    it('gives the Campaign Owner the Campaign name', async () => {
        const res = await getTable(campaignId, makeToken(ownerId, 'owner'));

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ name: 'Vault' });
    });

    it('answers a Player, a stranger, an unknown Campaign and an invalid id alike, with no data', async () => {
        const refusals = await Promise.all([
            getTable(campaignId, makeToken(playerId, 'player')),
            getTable(campaignId, makeToken(strangerId, 'stranger')),
            getTable(new ObjectId().toString(), makeToken(ownerId, 'owner')),
            getTable('not-an-id', makeToken(ownerId, 'owner')),
        ]);

        for (const res of refusals) {
            expect(res.status).toBe(404);
            expect(res.body).toEqual({ code: 'not_available' });
        }
    });

    it('refuses a request without a token', async () => {
        const res = await getTable(campaignId);

        expect(res.status).toBe(403);
        expect(res.text).not.toContain('Vault');
    });

    it('refuses a Campaign Owner who still has a Temporary Password', async () => {
        const token = signAccessToken({ _id: ownerId, username: 'owner', mustChangePassword: true }, new ObjectId());

        const res = await getTable(campaignId, token);

        expect(res.status).toBe(403);
        expect(res.body).toEqual({ code: 'password_change_required' });
    });

    it('refuses a Torchlit access token', async () => {
        const res = await getTable(campaignId, signAccessToken({ _id: ownerId, username: 'owner' }, new ObjectId(), TORCHLIT_AUDIENCE));

        expect(res.status).toBe(401);
    });
});
