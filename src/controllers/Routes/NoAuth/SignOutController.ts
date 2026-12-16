import { Response } from "express";
import RouteController from "../RouteController";
import logger from "../../../logger";
import { revokeSession } from "../../../services/sessions";
import { clearRefreshCookie } from "../../../util/refreshCookie";

export default class SignOutController extends RouteController {

    public async handleRequest(): Promise<Response | void> {
        try {
            const refreshToken = this.req.cookies?._refresh_token;
            if (refreshToken) await revokeSession(refreshToken);
        }
        catch (error) {
            // still clear the cookie below; the session expires on its own
            logger.warn({ error }, `revoking session on logout failed`);
        }

        clearRefreshCookie(this.res);
        return this.res.status(200).end();
    }
}
