import { Response } from "express";
import { ObjectId } from "mongodb";
import logger from "../../../logger";
import { updateMap } from "../../../services/maps";
import { mapAnswer } from "../../../util/mapAnswer";
import { parseMapKind, parseMapName } from "../../../util/mapFields";
import RouteController from "../RouteController";

// Changes a map's name, its kind or both. Behind verifyTableOwner.
export default class UpdateMapController extends RouteController {

    public async handleRequest(): Promise<Response | void> {
        const { campaignID, mapID } = this.req.params;
        if (!ObjectId.isValid(mapID)) return this.res.status(404).json({ code: 'not_available' });

        const name = this.req.body.name === undefined ? undefined : parseMapName(this.req.body.name);
        const kind = this.req.body.kind === undefined ? undefined : parseMapKind(this.req.body.kind);
        if (name === null || kind === null || (!name && !kind)) return this.res.status(400).json({ code: 'invalid_map' });

        try {
            const map = await updateMap(new ObjectId(campaignID), new ObjectId(mapID), { ...(name && { name }), ...(kind && { kind }) });
            if (!map) return this.res.status(404).json({ code: 'not_available' });

            logger.info({ campaignID, mapID, status: 200 }, `changed map '${mapID}' of campaign '${campaignID}'`);
            return this.res.status(200).json(mapAnswer(map));
        }
        catch (error) {
            logger.error({ campaignID, mapID, error, status: 500 }, `failed to change map '${mapID}' of campaign '${campaignID}'`);
            return this.res.status(500).end();
        }
    }
}
