import bcrypt from 'bcrypt';
import { Collection, Document, ObjectId } from 'mongodb';
import { getCollection } from '../db/Mongo';
import { revokeAllForUser } from './sessions';

// A Password Reset: sets the User's password to a Temporary Password, which they must replace through a Password Change,
// and ends all of that User's Sessions.
// Returns false when there is no such User.
export const resetPassword = async (userID: ObjectId, temporaryPassword: string): Promise<boolean> => {
    const usersCollection = <Collection<Document>> await getCollection('users');
    const password = await bcrypt.hash(temporaryPassword, 10);
    const { matchedCount } = await usersCollection.updateOne(
        { _id: userID },
        { $set: { password, mustChangePassword: true } }
    );
    if (matchedCount === 0) return false;
    await revokeAllForUser(userID);
    return true;
};
