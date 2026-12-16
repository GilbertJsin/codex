import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';

// The one place access tokens are signed. sid is the session _id, next to (not inside) the user claim.
export const signAccessToken = (user: { _id: ObjectId, username: string }, sessionId: ObjectId): string => {
    if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not set');
    return jwt.sign(
        { user: { _id: user._id, username: user.username }, sid: sessionId.toString() },
        process.env.JWT_SECRET,
        { expiresIn: '600s' },
    );
};
