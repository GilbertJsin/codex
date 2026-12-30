import { Response } from "express";
import { ObjectId } from "mongodb";
import logger from "../../../logger";
import { addMap } from "../../../services/maps";
import { mapAnswer } from "../../../util/mapAnswer";
import { parseMapKind, parseMapName } from "../../../util/mapFields";
import RouteController from "../RouteController";

// Adds a map to the Campaign: the image file is the request body, its name and kind are in the query. Behind verifyTableOwner.
export default class UploadMapController extends RouteController {

    public async handleRequest(): Promise<Response | void> {
        const { campaignID } = this.req.params;

        const name = parseMapName(this.req.query.name);
        const kind = parseMapKind(this.req.query.kind);
        if (!name || !kind) return this.res.status(400).json({ code: 'invalid_map' });

        try {
            const map = await addMap(new ObjectId(campaignID), { name, kind }, this.req.body);
            if (map === 'not-an-image') return this.res.status(415).json({ code: 'not_an_image' });
            if (map === 'too-many-pixels') return this.res.status(413).json({ code: 'too_many_pixels' });
            if (map === 'no-campaign') return this.res.status(404).json({ code: 'not_available' });

            logger.info({ campaignID, mapID: map._id, status: 201 }, `added map '${map._id}' to campaign '${campaignID}'`);
            return this.res.status(201).json(mapAnswer(map));
        }
        catch (error) {
            logger.error({ campaignID, error, status: 500 }, `failed to add a map to campaign '${campaignID}'`);
            return this.res.status(500).end();
        }
    }
}
