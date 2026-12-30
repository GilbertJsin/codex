import { NextFunction, Request, Response } from "express";
import { Collection, Document, ObjectId } from "mongodb";
import { getCollection } from "../db/Mongo";
import Campaign from "../interfaces/Campaign";
import logger from "../logger";
import { campaignRole } from "../util/campaignRole";

// Use after verifyToken, on every endpoint of the table screens: only the Campaign Owner of :campaignID gets past it.
// Everyone else gets the same answer as for a Campaign that doesn't exist, so it gives nothing away.
const verifyTableOwner = async (req: Request, res: Response, next: NextFunction) => {
    const userID = <ObjectId> req.user?._id;
    const { campaignID } = req.params;

    try {
        let campaign: Campaign | null = null;
        if (ObjectId.isValid(campaignID)) {
            const campaignsCollection = <Collection<Document>> await getCollection('campaigns');
            campaign = <Campaign | null> await campaignsCollection.findOne({ _id: new ObjectId(campaignID) }, { projection: { owner: 1, players: 1 } });
        }

        if (campaignRole(campaign, userID) !== 'owner') {
            logger.warn({ method: req.method, url: req.originalUrl, userID, status: 404 }, `user '${userID}' is not the Campaign Owner of '${campaignID}'`);
            return res.status(404).json({ code: 'not_available' });
        }
    } catch (error) {
        logger.error({ error, userID, campaignID, status: 500 }, `Campaign Owner check failed for user '${userID}'`);
        return res.status(500).end();
    }
    return next();
};

export default verifyTableOwner;
