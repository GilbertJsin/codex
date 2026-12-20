import { createHash, timingSafeEqual } from "crypto";
import { Response } from "express";
import RouteController from "../RouteController";
import logger from "../../../logger";
import { getUserObj } from "../../../db/Mongo";
import { redeemAuthCode } from "../../../services/authCodes";
import { issueTorchlitToken, revokeSessionByTorchlitToken, rotateTorchlitToken } from "../../../services/sessions";
import { ACCESS_TOKEN_LIFETIME_SECONDS, signAccessToken, TORCHLIT_AUDIENCE } from "../../../util/accessToken";
import { authenticateClient, torchlitClient } from "../../../util/torchlitClient";

// RFC 7636 section 4.1: 43 to 128 unreserved characters.
const CODE_VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

// S256: BASE64URL(SHA256(code_verifier)) equals the code_challenge (RFC 7636 section 4.6).
const matchesChallenge = (verifier: string, challenge: string): boolean => {
    if (!CODE_VERIFIER.test(verifier)) return false;
    const computed = createHash('sha256').update(verifier).digest('base64url');
    return computed.length === challenge.length && timingSafeEqual(Buffer.from(computed), Buffer.from(challenge));
};

// POST /api/auth/token: Torchlit swaps a one-time code, or its refresh token, for tokens (docs/adr/0003, RFC 6749 section 4.1.3 and 6).
export default class TokenController extends RouteController {

    public async handleRequest(): Promise<Response | void> {
        this.res.set('Cache-Control', 'no-store');
        this.res.set('Pragma', 'no-cache');
        try {
            if (!authenticateClient(this.req)) return this.invalidClient();
            const grantType = this.req.body?.grant_type;
            if (grantType === 'authorization_code') return await this.authorizationCode();
            if (grantType === 'refresh_token') return await this.refreshToken();
            if (typeof grantType !== 'string') return this.error('invalid_request', 'token request without a grant_type');
            return this.error('unsupported_grant_type', 'token request for a grant Codex does not offer');
        } catch (error) {
            logger.warn({ error, status: 500 }, `token request failed`);
            return this.res.status(500).json({ error: 'server_error' });
        }
    }

    // RFC 6749 section 5.2: 401, with a Basic challenge when the client tried HTTP Basic.
    private invalidClient(): Response {
        logger.info({ status: 401 }, `token request with wrong or missing client credentials`);
        if (this.req.headers.authorization !== undefined) this.res.set('WWW-Authenticate', 'Basic realm="codex"');
        return this.res.status(401).json({ error: 'invalid_client' });
    }

    private error(error: 'invalid_request' | 'invalid_grant' | 'unsupported_grant_type', message: string): Response {
        logger.info({ status: 400, error }, message);
        return this.res.status(400).json({ error });
    }

    private tokens(accessToken: string, refreshToken: string | null): Response {
        return this.res.status(200).json({
            access_token: accessToken,
            token_type: 'Bearer',
            expires_in: ACCESS_TOKEN_LIFETIME_SECONDS,
            // null in the grace window: the winning request already has the current refresh token
            ...(refreshToken !== null && { refresh_token: refreshToken }),
        });
    }

    // RFC 6749 section 4.1.3 with RFC 7636 section 4.6.
    private async authorizationCode(): Promise<Response> {
        const { code, code_verifier, redirect_uri } = this.req.body;
        if (typeof code !== 'string' || typeof code_verifier !== 'string' || typeof redirect_uri !== 'string') {
            return this.error('invalid_request', 'code exchange without a code, code_verifier or redirect_uri');
        }

        // redeeming uses the code up, so a wrong verifier or redirect URI still burns it
        const redeemed = await redeemAuthCode(code);
        if (!redeemed) return this.error('invalid_grant', 'code exchange with an unknown, expired or used code');
        if (redeemed.clientId !== torchlitClient()?.clientId || redeemed.redirectUri !== redirect_uri
            || !matchesChallenge(code_verifier, redeemed.codeChallenge)) {
            return this.error('invalid_grant', 'code exchange that does not match the code\'s client, redirect URI or PKCE challenge');
        }

        const user = await getUserObj(redeemed.userId);
        if (!user) return this.error('invalid_grant', 'code exchange for a User that no longer exists');
        // replaces any Torchlit refresh token the Session already had
        const refreshToken = await issueTorchlitToken(redeemed.sessionId);
        if (!refreshToken) return this.error('invalid_grant', 'code exchange for a Session that has ended');

        logger.info({ status: 200 }, `Torchlit swapped a one-time code for tokens`);
        return this.tokens(signAccessToken(user, redeemed.sessionId, TORCHLIT_AUDIENCE), refreshToken);
    }

    // RFC 6749 section 6. Fails once the Session has ended, so Torchlit learns of a sign-out at its next refresh.
    private async refreshToken(): Promise<Response> {
        const { refresh_token } = this.req.body;
        if (typeof refresh_token !== 'string') return this.error('invalid_request', 'refresh without a refresh_token');

        const session = await rotateTorchlitToken(refresh_token);
        if (!session) return this.error('invalid_grant', 'Torchlit refresh token is invalid, expired or its Session has ended');

        const user = await getUserObj(session.userId);
        if (!user) {
            // rotated tokens are already replaced, so end the Session by the token we hold (new one, else the old one)
            await revokeSessionByTorchlitToken(session.token ?? refresh_token);
            return this.error('invalid_grant', 'Torchlit refresh for a User that no longer exists');
        }

        logger.info({ status: 200 }, `Torchlit refreshed its tokens`);
        return this.tokens(signAccessToken(user, session.sessionId, TORCHLIT_AUDIENCE), session.token);
    }
}
