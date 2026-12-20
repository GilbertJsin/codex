import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { SIGNING_ALGORITHM, signingKeys } from './signingKeys';

// The one place access tokens are signed: RS256 with the current key, its thumbprint as kid.
// sid is the session _id, next to (not inside) the user claim.
// mustChangePassword sits next to sid too, and only when true, so ordinary tokens are unchanged.
export const signAccessToken = (user: { _id: ObjectId, username: string, mustChangePassword?: boolean }, sessionId: ObjectId): string => {
    const { privateKey, kid } = signingKeys().current;
    return jwt.sign(
        {
            user: { _id: user._id, username: user.username },
            sid: sessionId.toString(),
            ...(user.mustChangePassword === true && { mustChangePassword: true }),
        },
        privateKey,
        { algorithm: SIGNING_ALGORITHM, keyid: kid, expiresIn: '600s' },
    );
};
