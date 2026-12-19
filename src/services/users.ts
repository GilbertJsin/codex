import { Collection, Document, MongoServerError, ObjectId } from "mongodb";
import { getCollection } from "../db/Mongo";
import ANIMALS from "../enum/ANIMALS";
import { randomChoice, randomColor } from "../util/util";

export class UsernameTakenError extends Error {
    constructor(username: string) {
        super(`username '${username}' is already taken`);
    }
}

interface NewUser {
    username: string,
    hashedPassword: string,
    isAdmin: boolean,
    mustChangePassword?: boolean
}

// Inserts a User with a random profile picture. Throws UsernameTakenError when the case-insensitive
// username index already holds the name.
export const createUser = async ({ username, hashedPassword, isAdmin, mustChangePassword }: NewUser): Promise<ObjectId> => {
    const usersCollection = <Collection<Document>> await getCollection('users');
    try {
        const { insertedId } = await usersCollection.insertOne({
            username,
            password: hashedPassword,
            settings: {
                pfpID: randomChoice(ANIMALS),
                pfpColor: randomColor()
            },
            campaigns: [],
            characters: [],
            isAdmin,
            ...(mustChangePassword ? { mustChangePassword: true } : {})
        });
        return insertedId;
    }
    catch (error) {
        if (error instanceof MongoServerError && error.code === 11000) throw new UsernameTakenError(username);
        throw error;
    }
}

// A User as the admin users screen shows it: no password or other private fields.
export const ADMIN_VIEW_PROJECTION = { username: 1, settings: 1, isAdmin: 1, mustChangePassword: 1 };

export const toAdminView = (user: Document) => ({
    _id: user._id.toString(),
    username: user.username,
    settings: user.settings,
    isAdmin: !!user.isAdmin,
    mustChangePassword: !!user.mustChangePassword
});
