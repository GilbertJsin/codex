import { Response } from "express";
import { Collection, Document, ObjectId } from "mongodb";
import { getCollection } from "../../../db/Mongo";
import Campaign from "../../../interfaces/Campaign";
import logger from "../../../logger";
import { announceCampaignRemoval } from "../../../services/campaignRemovals";
import { deleteCampaignMaps } from "../../../services/maps";
import RouteController from "../RouteController";

export default class DeleteCampaignController extends RouteController {
    
    public async handleRequest(): Promise<void | Response<any, Record<string, any>>> {
        const { campaignID } = this.req.body;

        logger.info({ campaignID }, `attempting to delete campaign '${campaignID}'`);

        try {
    
            const usersCollection = <Collection<Document>> await getCollection('users');
            const campaignsCollection = <Collection<Document>> await getCollection('campaigns');
            const invitesCollection = <Collection<Document>> await getCollection('invites');
    
            const campaignInfo = <Campaign> await campaignsCollection.findOne({_id: new ObjectId(campaignID)});

            if (! campaignInfo) {
                logger.info({ campaignID, status: 404 }, `failed deleting campaign '${campaignID}'; does not exist`);
                return this.res.status(404).end();
            }
    
            // first, so that if a file can't be deleted the campaign is still there to try again
            await deleteCampaignMaps(campaignInfo._id);

            // remove campaign's invite (if there is any) from the "invites collection"
            if (campaignInfo.invite) {
                await invitesCollection.deleteOne({_id: campaignInfo.invite});
            }
    
            // remove campaign from the campaigns coll
            await campaignsCollection.deleteOne({ _id: campaignInfo._id });

            // and from the campaign list of every User who has it. Only now, so that if the campaign can't be deleted its Campaign Owner
            // still sees it and can try again; an id left behind here is skipped wherever the lists are read
            await usersCollection.updateMany({ campaigns: campaignInfo._id }, <Document> { $pull: { campaigns: campaignInfo._id } }).catch(error =>
                logger.error({ campaignID, error }, `failed removing campaign '${campaignID}' from its users' campaign lists`));

            // and any map added since the first time; from here on an upload finds the campaign gone (services/maps.ts)
            await deleteCampaignMaps(campaignInfo._id).catch(error =>
                logger.error({ campaignID, error }, `failed deleting the last maps of campaign '${campaignID}'`));

            // and everyone from its room
            announceCampaignRemoval({ kind: 'campaign-deleted', campaignID: campaignInfo._id.toString() });

            logger.info({ campaignID, status: 200 }, `deleted campaign '${campaignID}' succesfully`);    
            return this.res.status(200).send();
        }
        catch (error) {
            logger.warn({ campaignID, error, status: 401 }, `failed deleting campaign '${campaignID}'; fallback`);
            return this.res.status(401).end();
        }
    }
}