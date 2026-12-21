import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { codexIssuer } from './issuer';
import { SIGNING_ALGORITHM, signingKeys } from './signingKeys';

// Tokens for Codex itself.
export const CODEX_AUDIENCE = 'codex';
// Tokens Codex issues to Torchlit (docs/adr/0003). Only the endpoints Torchlit needs accept them.
export const TORCHLIT_AUDIENCE = 'torchlit';

// How long an access token is valid; Torchlit's token response says so as expires_in.
export const ACCESS_TOKEN_LIFETIME_SECONDS = 600;

export type AccessTokenAudience = typeof CODEX_AUDIENCE | typeof TORCHLIT_AUDIENCE;

// The audiences an endpoint accepts access tokens for: at least one.
export type AcceptedAudiences = [AccessTokenAudience, ...AccessTokenAudience[]];

// The one place access tokens are signed: RS256 with the current key, its thumbprint as kid.
// Claims follow OIDC (sub, preferred_username, iss, aud, iat, exp); sid is the session _id and
// mustChangePassword is only there when true, both as private claims.
export const signAccessToken = (user: { _id: ObjectId, username: string, mustChangePassword?: boolean }, sessionId: ObjectId, audience: AccessTokenAudience = CODEX_AUDIENCE): string => {
    const { privateKey, kid } = signingKeys().current;
    return jwt.sign(
        {
            preferred_username: user.username,
            sid: sessionId.toString(),
            ...(user.mustChangePassword === true && { mustChangePassword: true }),
        },
        privateKey,
        {
            algorithm: SIGNING_ALGORITHM,
            keyid: kid,
            subject: user._id.toString(),
            issuer: codexIssuer(),
            audience,
            expiresIn: ACCESS_TOKEN_LIFETIME_SECONDS,
        },
    );
};
