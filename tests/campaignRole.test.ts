import request from 'supertest';
import { Collection, Document, ObjectId } from 'mongodb';
import { getCollection } from '../src/db/Mongo';
import { signAccessToken, TORCHLIT_AUDIENCE } from '../src/util/accessToken';
import { buildApp, insertUser, makeToken, useTestDB } from './helpers';

useTestDB();

const app = buildApp();

const campaigns = async () => <Collection<Document>> await getCollection('campaigns');

const insertCampaign = async (name: string, owner: ObjectId, playerIDs: ObjectId[] = []) => {
    const { insertedId } = await (await campaigns()).insertOne({
        name, system: 'dnd5e', owner, players: playerIDs.map(playerID => ({ playerID })), npcs: [], monsters: [],
    });
    return insertedId;
};

const torchlitToken = (_id: ObjectId, username: string) =>
    signAccessToken({ _id, username }, new ObjectId(), TORCHLIT_AUDIENCE);

const getRole = (campaignId: string, token: string) => request(app).get(`/api/campaigns/${campaignId}/role`)
    .set('Authorization', `Bearer ${token}`);

const getMyCampaigns = (token: string) => request(app).get('/api/my-campaigns')
    .set('Authorization', `Bearer ${token}`);

let ownerId: ObjectId;
let playerId: ObjectId;
let strangerId: ObjectId;

beforeEach(async () => {
    await (await campaigns()).deleteMany({});
    ownerId = await insertUser('owner');
    playerId = await insertUser('player');
    strangerId = await insertUser('stranger');
});

describe('GET /api/campaigns/:id/role', () => {
    it('says owner for the Campaign Owner', async () => {
        const campaignId = await insertCampaign('Vault', ownerId, [playerId]);

        const res = await getRole(campaignId.toString(), makeToken(ownerId, 'owner'));

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ role: 'owner' });
    });

    it('says player for a Player', async () => {
        const campaignId = await insertCampaign('Vault', ownerId, [playerId]);

        const res = await getRole(campaignId.toString(), makeToken(playerId, 'player'));

        expect(res.body).toEqual({ role: 'player' });
    });

    it('says none for a User who neither owns nor plays in the Campaign', async () => {
        const campaignId = await insertCampaign('Vault', ownerId, [playerId]);

        const res = await getRole(campaignId.toString(), makeToken(strangerId, 'stranger'));

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ role: 'none' });
    });

    it('says none for a Campaign that does not exist', async () => {
        const res = await getRole(new ObjectId().toString(), makeToken(ownerId, 'owner'));

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ role: 'none' });
    });

    it('says none for an id that is not a Campaign id', async () => {
        const res = await getRole('not-an-id', makeToken(ownerId, 'owner'));

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ role: 'none' });
    });

    it('accepts a Torchlit access token', async () => {
        const campaignId = await insertCampaign('Vault', ownerId, [playerId]);

        const res = await getRole(campaignId.toString(), torchlitToken(playerId, 'player'));

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ role: 'player' });
    });

    it('refuses a request without a token', async () => {
        const campaignId = await insertCampaign('Vault', ownerId);

        const res = await request(app).get(`/api/campaigns/${campaignId}/role`);

        expect(res.status).toBe(403);
    });
});

describe('GET /api/my-campaigns', () => {
    it('lists the Campaigns the User owns or plays in, with their role in each', async () => {
        const owned = await insertCampaign('Owned', playerId, [strangerId]);
        const joined = await insertCampaign('Joined', ownerId, [playerId]);
        await insertCampaign('Elsewhere', ownerId, [strangerId]);

        const res = await getMyCampaigns(makeToken(playerId, 'player'));

        expect(res.status).toBe(200);
        expect(res.body).toHaveLength(2);
        expect(res.body).toEqual(expect.arrayContaining([
            { _id: owned.toString(), name: 'Owned', system: 'dnd5e', role: 'owner' },
            { _id: joined.toString(), name: 'Joined', system: 'dnd5e', role: 'player' },
        ]));
    });

    it('is empty for a User in no Campaign', async () => {
        await insertCampaign('Vault', ownerId, [playerId]);

        const res = await getMyCampaigns(makeToken(strangerId, 'stranger'));

        expect(res.status).toBe(200);
        expect(res.body).toEqual([]);
    });

    it('accepts a Torchlit access token', async () => {
        const campaignId = await insertCampaign('Vault', ownerId);

        const res = await getMyCampaigns(torchlitToken(ownerId, 'owner'));

        expect(res.status).toBe(200);
        expect(res.body).toEqual([{ _id: campaignId.toString(), name: 'Vault', system: 'dnd5e', role: 'owner' }]);
    });
});

describe('every other endpoint', () => {
    it.each([
        ['get', '/api/dashboard'],
        ['get', '/api/characters'],
        ['post', '/api/auth/signout-all'],
        ['post', '/api/auth/change-password'],
    ] as const)('refuses a Torchlit access token on %s %s', async (method, path) => {
        const res = await request(app)[method](path).set('Authorization', `Bearer ${torchlitToken(ownerId, 'owner')}`);

        expect(res.status).toBe(401);
    });

    it('still accepts a Codex access token', async () => {
        const res = await request(app).get('/api/characters').set('Authorization', `Bearer ${makeToken(ownerId, 'owner')}`);

        expect(res.status).not.toBe(401);
    });
});
