import { Response } from "express";
import { Collection, Document, ObjectId } from "mongodb";
import { getCollection } from "../../../db/Mongo";
import Campaign from "../../../interfaces/Campaign";
import logger from "../../../logger";
import { campaignRole } from "../../../util/campaignRole";
import RouteController from "../RouteController";

// The Campaigns the signed-in User owns or plays in, each as { _id, name, system, role }.
export default class GetMyCampaignsController extends RouteController {

    public async handleRequest(): Promise<void | Response<any, Record<string, any>>> {
        const userID = <ObjectId> this.req.user?._id;

        try {
            const campaignsCollection = <Collection<Document>> await getCollection('campaigns');
            const campaigns = <Campaign[]> await campaignsCollection
                .find({ $or: [{ owner: userID }, { 'players.playerID': userID }] }, { projection: { name: 1, system: 1, owner: 1, players: 1 } })
                .toArray();

            const body = campaigns.map(campaign => ({
                _id: campaign._id,
                name: campaign.name,
                system: campaign.system,
                role: campaignRole(campaign, userID),
            }));

            logger.info({ userID, count: body.length, status: 200 }, `listed the campaigns of user '${userID}'`);
            return this.res.status(200).json(body);
        }
        catch (error) {
            logger.error({ userID, error, status: 500 }, `failed to list the campaigns of user '${userID}'`);
            return this.res.status(500).end();
        }
    }
}
