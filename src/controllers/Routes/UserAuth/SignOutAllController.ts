import { Response } from "express";
import RouteController from "../RouteController";
import logger from "../../../logger";
import { revokeAllForUser } from "../../../services/sessions";
import { clearRefreshCookie } from "../../../util/refreshCookie";

export default class SignOutAllController extends RouteController {

    public async handleRequest(): Promise<Response | void> {
        try {
            await revokeAllForUser(this.req.user!._id);
            clearRefreshCookie(this.res);
            return this.res.status(200).end();
        }
        catch (error) {
            logger.warn({ error }, `sign out of all sessions failed`);
            return this.res.status(500).send('Signout failed');
        }
    }
}
