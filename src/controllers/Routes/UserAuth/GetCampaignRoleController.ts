import { Response } from "express";
import { Collection, Document, ObjectId } from "mongodb";
import { getCollection } from "../../../db/Mongo";
import Campaign from "../../../interfaces/Campaign";
import logger from "../../../logger";
import { campaignRole } from "../../../util/campaignRole";
import RouteController from "../RouteController";

// The signed-in User's role in one Campaign: owner, player or none (also none for an unknown or invalid id).
export default class GetCampaignRoleController extends RouteController {

    public async handleRequest(): Promise<void | Response<any, Record<string, any>>> {
        const campaignID = this.req.params.id;
        const userID = <ObjectId> this.req.user?._id;

        try {
            let campaign: Campaign | null = null;
            if (ObjectId.isValid(campaignID)) {
                const campaignsCollection = <Collection<Document>> await getCollection('campaigns');
                campaign = <Campaign | null> await campaignsCollection.findOne({ _id: new ObjectId(campaignID) }, { projection: { owner: 1, players: 1 } });
            }
            const role = campaignRole(campaign, userID);

            logger.info({ userID, campaignID, role, status: 200 }, `user '${userID}' has role '${role}' in campaign '${campaignID}'`);
            return this.res.status(200).json({ role });
        }
        catch (error) {
            logger.error({ userID, campaignID, error, status: 500 }, `failed to get the role of user '${userID}' in campaign '${campaignID}'`);
            return this.res.status(500).end();
        }
    }
}
