import { Response } from "express";
import { ObjectId } from "mongodb";
import logger from "../../../logger";
import { listMaps } from "../../../services/maps";
import { mapAnswer } from "../../../util/mapAnswer";
import RouteController from "../RouteController";

// The Campaign's maps, oldest first. Behind verifyTableOwner.
export default class GetMapsController extends RouteController {

    public async handleRequest(): Promise<Response | void> {
        const { campaignID } = this.req.params;

        try {
            const maps = await listMaps(new ObjectId(campaignID));
            return this.res.status(200).json(maps.map(mapAnswer));
        }
        catch (error) {
            logger.error({ campaignID, error, status: 500 }, `failed to list the maps of campaign '${campaignID}'`);
            return this.res.status(500).end();
        }
    }
}
