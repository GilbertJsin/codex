import { Response } from "express";
import { ObjectId } from "mongodb";
import logger from "../../../logger";
import { deleteMap } from "../../../services/maps";
import RouteController from "../RouteController";

// Deletes a map and its files. Behind verifyTableOwner.
export default class DeleteMapController extends RouteController {

    public async handleRequest(): Promise<Response | void> {
        const { campaignID, mapID } = this.req.params;

        try {
            if (!ObjectId.isValid(mapID) || !await deleteMap(new ObjectId(campaignID), new ObjectId(mapID))) {
                return this.res.status(404).json({ code: 'not_available' });
            }

            logger.info({ campaignID, mapID, status: 204 }, `deleted map '${mapID}' of campaign '${campaignID}'`);
            return this.res.status(204).end();
        }
        catch (error) {
            logger.error({ campaignID, mapID, error, status: 500 }, `failed to delete map '${mapID}' of campaign '${campaignID}'`);
            return this.res.status(500).end();
        }
    }
}
