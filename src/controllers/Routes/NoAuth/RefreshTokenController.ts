import { Response } from "express"
import { getUserObj } from "../../../db/Mongo";
import RouteController from "../RouteController"
import logger from "../../../logger";
import { revokeSession, rotateSession } from "../../../services/sessions";
import { signAccessToken } from "../../../util/accessToken";
import { clearRefreshCookie, setRefreshCookie } from "../../../util/refreshCookie";

export default class RefreshTokenController extends RouteController {
    
    public async handleRequest(): Promise<Response | void> {
        try {
            const refreshToken = this.req.cookies?._refresh_token;

            if (!refreshToken) {
                logger.info({ status: 401 }, `refresh token does not exist`);
                return this.res.status(401).send('Invalid token.');
            }

            const session = await rotateSession(refreshToken);

            if (!session) {
                logger.info({ status: 401 }, `refresh token is invalid, expired or revoked`);
                clearRefreshCookie(this.res);
                return this.res.status(401).send('Invalid token.');
            }

            const user = await getUserObj(session.userId);

            if (!user) {
                logger.info({ status: 401 }, `session belongs to a user that no longer exists`);
                // rotated tokens are already replaced, so revoke by the token we hold (new one, else the old one)
                await revokeSession(session.token ?? refreshToken);
                clearRefreshCookie(this.res);
                return this.res.status(401).send('Invalid token.');
            }

            // null token: grace-window request, the winning tab already has the current cookie, so leave it alone
            if (session.token !== null) setRefreshCookie(this.res, session.token);

            return this.res.status(200).json({
                accessToken: signAccessToken(user, session.sessionId),
                mustChangePassword: user.mustChangePassword === true
            });

        } catch (error) {
            logger.warn({ error, status: 403 }, `refresh failed`);
            return this.res.status(403).send('Login failed');
        }        
    }
}
