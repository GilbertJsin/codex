import express from 'express';
import { Collection, ObjectId } from 'mongodb';
import request from 'supertest';
import { getCollection } from '../src/db/Mongo';
import logger from '../src/logger';
import ownerRoutes from '../src/routes/OwnerRoutes';
import { buildApp, insertUser, makeToken, useTestDB, usersCollection } from './helpers';

useTestDB();

let app: express.Express;
let ownerID: ObjectId;
let playerID: ObjectId;
let otherPlayerID: ObjectId;
let campaignID: ObjectId;
let otherCampaignID: ObjectId;

beforeAll(() => {
    app = buildApp();
    app.use('/', ownerRoutes);
});

beforeEach(async () => {
    const campaigns = (await getCollection('campaigns'))!;
    await campaigns.deleteMany({});
    campaignID = new ObjectId();
    otherCampaignID = new ObjectId();
    const inBoth = { campaigns: [campaignID, otherCampaignID] };
    ownerID = await insertUser('owner', inBoth);
    playerID = await insertUser('player', inBoth);
    otherPlayerID = await insertUser('other-player', inBoth);
    const campaign = { system: 'Cairn', owner: ownerID, players: [{ playerID, characterID: new ObjectId() }, { playerID: otherPlayerID }], npcs: [], monsters: [] };
    await campaigns.insertMany([
        { _id: campaignID, name: 'Barrowmaze', ...campaign },
        { _id: otherCampaignID, name: 'Tomb of the Serpent Kings', ...campaign },
    ]);
});

afterEach(() => jest.restoreAllMocks());

const deleteCampaign = () => request(app).post('/api/delete-campaign')
    .set('Authorization', `Bearer ${makeToken(ownerID, 'owner')}`)
    .send({ campaignID: campaignID.toString() });

const get = (path: string, userID: ObjectId) => request(app).get(path).set('Authorization', `Bearer ${makeToken(userID, 'user')}`);

// Read from the database: the dashboard leaves out ids of deleted Campaigns, so it can't show whether one was left behind.
const campaignListOf = async (userID: ObjectId) =>
    (await (await usersCollection()).findOne({ _id: userID }))!.campaigns.map(String);

const dashboardCampaigns = async (userID: ObjectId) => {
    const res = await get('/api/dashboard', userID);
    expect(res.status).toBe(200);
    return res.body.userInfo.campaigns.map((campaign: { name: string }) => campaign.name);
};

describe('deleting a Campaign', () => {
    it("removes it, and only it, from the campaign list of the Campaign Owner and every Player", async () => {
        expect((await deleteCampaign()).status).toBe(200);

        for (const userID of [ownerID, playerID, otherPlayerID]) {
            expect(await campaignListOf(userID)).toEqual([otherCampaignID.toString()]);
        }
    });

    it("can be tried again from the dashboard if the Campaign itself could not be deleted", async () => {
        const invite = await (await getCollection('invites'))!.insertOne({ campaign_id: campaignID, invite_code: 'abc', password: '' });
        await (await getCollection('campaigns'))!.updateOne({ _id: campaignID }, { $set: { invite: invite.insertedId } });
        const deleteOne = Collection.prototype.deleteOne;
        const failing = jest.spyOn(Collection.prototype, 'deleteOne').mockImplementation(async function (this: Collection, ...args: any[]) {
            if (this.collectionName === 'campaigns') throw new Error('database unavailable');
            return (<any> deleteOne).apply(this, args);
        });
        expect((await deleteCampaign()).status).toBe(401);
        expect(await dashboardCampaigns(ownerID)).toEqual(['Barrowmaze', 'Tomb of the Serpent Kings']);

        failing.mockRestore();
        expect((await deleteCampaign()).status).toBe(200);
        expect(await dashboardCampaigns(ownerID)).toEqual(['Tomb of the Serpent Kings']);
        expect(await campaignListOf(ownerID)).toEqual([otherCampaignID.toString()]);
    });

    it("still succeeds if the campaign lists can't be updated once the Campaign is gone", async () => {
        jest.spyOn(Collection.prototype, 'updateMany').mockRejectedValueOnce(<never> new Error('database unavailable'));

        expect((await deleteCampaign()).status).toBe(200);
        expect(await dashboardCampaigns(ownerID)).toEqual(['Tomb of the Serpent Kings']);
    });

    it("logs the success with status 200", async () => {
        const info = jest.spyOn(logger, 'info');
        await deleteCampaign();

        expect(info).toHaveBeenCalledWith(
            { campaignID: campaignID.toString(), status: 200 }, expect.stringContaining('deleted campaign'));
    });
});

describe("a User whose campaign list still has the id of a deleted Campaign", () => {
    beforeEach(async () => {
        await (await getCollection('campaigns'))!.deleteOne({ _id: campaignID });
    });

    it("gets a dashboard without it", async () => {
        expect(await dashboardCampaigns(playerID)).toEqual(['Tomb of the Serpent Kings']);
    });

    it("gets 404 when opening it, as for any Campaign they are not in", async () => {
        expect((await get(`/api/game/${campaignID}`, playerID)).status).toBe(404);
        expect((await get(`/api/game/${otherCampaignID}`, playerID)).status).toBe(200);
    });
});
