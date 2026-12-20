import { Response } from "express";
import RouteController from "../RouteController";
import logger from "../../../logger";
import { revokeSessionByTorchlitToken } from "../../../services/sessions";
import { authenticateClient } from "../../../util/torchlitClient";

// POST /api/auth/revoke: signing out of Torchlit ends the Session, in Codex too (docs/adr/0003, RFC 7009).
export default class RevokeController extends RouteController {

    public async handleRequest(): Promise<Response | void> {
        try {
            if (!authenticateClient(this.req)) {
                logger.info({ status: 401 }, `revoke request with wrong or missing client credentials`);
                if (this.req.headers.authorization !== undefined) this.res.set('WWW-Authenticate', 'Basic realm="codex"');
                return this.res.status(401).json({ error: 'invalid_client' });
            }
            // token_type_hint is optional and ignored: Torchlit holds only refresh tokens to revoke (RFC 7009 section 2.1)
            const token = this.req.body?.token;
            if (typeof token !== 'string') {
                logger.info({ status: 400, error: 'invalid_request' }, `revoke request without a token`);
                return this.res.status(400).json({ error: 'invalid_request' });
            }
            // RFC 7009 section 2.2: 200 even for a token that names no Session
            await revokeSessionByTorchlitToken(token);
            logger.info({ status: 200 }, `Torchlit revoked its refresh token`);
            return this.res.status(200).end();
        } catch (error) {
            logger.warn({ error, status: 500 }, `revoke request failed`);
            return this.res.status(500).json({ error: 'server_error' });
        }
    }
}
