import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { codexIssuer } from './issuer';
import { SIGNING_ALGORITHM, signingKeys } from './signingKeys';

// Tokens for Codex itself; tokens for Torchlit are a separate concern.
export const ACCESS_TOKEN_AUDIENCE = 'codex';

// The one place access tokens are signed: RS256 with the current key, its thumbprint as kid.
// Claims follow OIDC (sub, preferred_username, iss, aud, iat, exp); sid is the session _id and
// mustChangePassword is only there when true, both as private claims.
export const signAccessToken = (user: { _id: ObjectId, username: string, mustChangePassword?: boolean }, sessionId: ObjectId): string => {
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
            audience: ACCESS_TOKEN_AUDIENCE,
            expiresIn: '600s',
        },
    );
};
