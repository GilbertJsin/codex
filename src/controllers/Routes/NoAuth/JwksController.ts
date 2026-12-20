import { Response } from "express";
import RouteController from "../RouteController";
import logger from "../../../logger";
import { SIGNING_ALGORITHM, signingKeys } from "../../../util/signingKeys";

// Unauthenticated: the public keys that verify Codex's access tokens (docs/adr/0002), current first.
// Verifiers pick the key by the kid in the token header and re-fetch on an unknown kid.
// Cached for 5 minutes, half an access token's lifetime, so a rotation reaches verifiers well before
// tokens signed by the dropped key could still be in use.
export default class JwksController extends RouteController {

    public async handleRequest(): Promise<Response | void> {
        try {
            const keys = signingKeys().all.map(({ kid, publicKey }) => {
                const { kty, n, e } = publicKey.export({ format: 'jwk' });
                return { kty, n, e, kid, alg: SIGNING_ALGORITHM, use: 'sig' };
            });
            return this.res.status(200).set('Cache-Control', 'public, max-age=300').json({ keys });
        }
        catch (error) {
            logger.error({ error, status: 500 }, `publishing the JWKS failed`);
            return this.res.status(500).end();
        }
    }
}
