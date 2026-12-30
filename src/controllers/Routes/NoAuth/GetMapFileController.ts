import { Response } from "express";
import logger from "../../../logger";
import { configuredMapsDir, mapFileName, mapFileType } from "../../../services/mapFiles";
import { findLinkedMap } from "../../../services/maps";
import { readMapFileLink } from "../../../util/mapFileLink";
import RouteController from "../RouteController";

// One file of a map, for whoever has the link the server signed for it. Every refusal is the same answer.
export default class GetMapFileController extends RouteController {

    public async handleRequest(): Promise<Response | void> {
        try {
            const link = readMapFileLink(this.req.params.token);
            const map = link && await findLinkedMap(link);
            if (!link || !map) return this.res.status(404).json({ code: 'not_available' });

            // sendFile answers range requests, which video needs
            this.res.sendFile(mapFileName(map, link.file), {
                root: configuredMapsDir(),
                cacheControl: false,
                headers: {
                    'Content-Type': mapFileType(map, link.file),
                    'Cache-Control': 'private, max-age=600',
                    'X-Content-Type-Options': 'nosniff',
                },
            }, (error) => {
                if (!error || this.res.headersSent) return;
                // these were for the file, not for this answer
                this.res.removeHeader('Cache-Control');
                this.res.removeHeader('Content-Type');
                // a range past the end of the file
                if ((<Error & { status?: number }> error).status === 416) return this.res.status(416).end();

                logger.error({ mapID: link.mapID, error, status: 404 }, `failed to send the ${link.file} of map '${link.mapID}'`);
                return this.res.status(404).json({ code: 'not_available' });
            });
        }
        catch (error) {
            logger.error({ error, status: 500 }, `failed to send a map's file`);
            return this.res.status(500).end();
        }
    }
}
