import { Collection, Document } from "mongodb";
import { getCollection } from "../db/Mongo";

export const isInstanceEmpty = async (): Promise<boolean> => {
    const usersCollection = <Collection<Document>> await getCollection('users');
    return (await usersCollection.countDocuments({}, { limit: 1 })) === 0;
}

// ALLOW_SIGNUP keeps Sign-up closed unless it is 'true', except while the instance has zero Users:
// then Sign-up is open so the first User can become the Admin (docs/adr/0001-first-user-becomes-admin.md).
export const isSignupOpen = async (): Promise<boolean> =>
    signupAllowedBySetting() || await isInstanceEmpty();

export const signupAllowedBySetting = (): boolean => process.env.ALLOW_SIGNUP === 'true';
