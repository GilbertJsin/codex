import { Response } from "express";
import RouteController from "../RouteController";
import logger from "../../../logger";
import { getUserObj } from "../../../db/Mongo";
import { issueAuthCode } from "../../../services/authCodes";
import { findSessionByCookieToken } from "../../../services/sessions";
import { isRegisteredClientId, isRegisteredRedirectUri } from "../../../util/torchlitClient";

// Shown instead of redirecting when the request can't be trusted to name Torchlit's own redirect URI
// (RFC 6749 section 4.1.2.1): an unknown client_id or an unlisted redirect_uri is never redirected to.
const ERROR_PAGE = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Sign-in failed - Codex</title></head>
<body>
<h1>Sign-in failed</h1>
<p>This sign-in link isn't valid. Go back to the app you came from and try signing in again.</p>
</body>
</html>
`;

// An S256 code_challenge is BASE64URL(SHA256(code_verifier)) without padding: always 43 characters (RFC 7636 section 4.2).
const S256_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

// Torchlit's callback with these parameters added to any it already has.
const callbackUrl = (redirectUri: string, params: Record<string, string | undefined>): string => {
    const url = new URL(redirectUri);
    for (const [name, value] of Object.entries(params)) {
        if (value !== undefined) url.searchParams.set(name, value);
    }
    return url.toString();
};

// GET /api/auth/authorize: the start of a Torchlit Sign-in (docs/adr/0003).
export default class AuthorizeController extends RouteController {

    // The Codex sign-in page, told to come back to this same request once the User is signed in.
    private sendToSignIn() {
        logger.info({ status: 302 }, `authorize request without a Session, sent to sign in`);
        return this.res.redirect(`/#/auth?return=${encodeURIComponent(this.req.originalUrl)}`);
    }

    public async handleRequest(): Promise<Response | void> {
        try {
            return await this.authorize();
        } catch (error) {
            logger.error({ error, status: 500 }, `authorize failed`);
            return this.res.status(500).type('html').send(ERROR_PAGE);
        }
    }

    private async authorize(): Promise<Response | void> {
        const { client_id, redirect_uri, response_type, state, code_challenge, code_challenge_method } = this.req.query;

        if (!isRegisteredClientId(client_id) || !isRegisteredRedirectUri(redirect_uri)) {
            logger.info({ status: 400 }, `authorize request with an unknown client or redirect URI`);
            return this.res.status(400).type('html').send(ERROR_PAGE);
        }

        const redirectUri = <string> redirect_uri;
        // A state given twice is no state: it can't be echoed back.
        const echoedState = typeof state === 'string' ? state : undefined;

        if (response_type !== 'code' || echoedState === undefined
            || typeof code_challenge !== 'string' || !S256_CHALLENGE.test(code_challenge)
            || code_challenge_method !== 'S256') {
            logger.info({ status: 302 }, `invalid authorize request`);
            return this.res.redirect(callbackUrl(redirectUri, { error: 'invalid_request', state: echoedState }));
        }

        // No consent screen: Torchlit is Codex's own client. A refresh cookie means this device already has a Session.
        const refreshToken = this.req.cookies?._refresh_token;
        const session = typeof refreshToken === 'string' ? await findSessionByCookieToken(refreshToken) : null;
        const user = session ? await getUserObj(session.userId) : null;

        // a Temporary Password gets no code: the sign-in page shows the forced Password Change, then comes back here
        if (!session || !user || user.mustChangePassword === true) return this.sendToSignIn();

        const code = await issueAuthCode({
            sessionId: session.sessionId,
            userId: session.userId,
            clientId: <string> client_id,
            redirectUri,
            codeChallenge: code_challenge,
        });
        logger.info({ status: 302 }, `authorize request joined an existing Session, code issued`);
        // the Location carries the one-time code (RFC 6749 section 10.5)
        this.res.set('Cache-Control', 'no-store');
        return this.res.redirect(callbackUrl(redirectUri, { code, state: echoedState }));
    }
}
