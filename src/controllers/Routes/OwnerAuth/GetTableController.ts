import { Response } from "express";
import { Collection, Document, ObjectId } from "mongodb";
import { getCollection } from "../../../db/Mongo";
import logger from "../../../logger";
import RouteController from "../RouteController";

// What a table screen needs to open. Behind verifyTableOwner.
export default class GetTableController extends RouteController {

    public async handleRequest(): Promise<Response | void> {
        const { campaignID } = this.req.params;

        try {
            const campaignsCollection = <Collection<Document>> await getCollection('campaigns');
            const campaign = await campaignsCollection.findOne({ _id: new ObjectId(campaignID) }, { projection: { name: 1 } });
            // deleted since the owner check
            if (! campaign) return this.res.status(404).json({ code: 'not_available' });

            return this.res.status(200).json({ name: campaign.name });
        }
        catch (error) {
            logger.error({ campaignID, error, status: 500 }, `failed to open the table of campaign '${campaignID}'`);
            return this.res.status(500).end();
        }
    }
}
