import { Collection, Document, MongoServerError, ObjectId, WithId } from "mongodb";
import { getCollection, USERNAME_COLLATION } from "../db/Mongo";
import ANIMALS from "../enum/ANIMALS";
import { randomChoice, randomColor } from "../util/util";

export class UsernameTakenError extends Error {
    constructor(username: string) {
        super(`username '${username}' is already taken`);
    }
}

// Sign-up and Account Creation store the username trimmed; '' means it is missing or blank.
export const normalizeUsername = (username: unknown): string =>
    typeof username === 'string' ? username.trim() : '';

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

// Finds the User a typed username refers to. Usernames compare case-insensitively, but a database that still
// has names differing only by case keeps its old index (see ensureUsernameIndex), so an exact match wins first.
// Names are stored trimmed now, but older ones may keep surrounding spaces, so the name as typed is tried before the trimmed one.
export const findUserByUsername = async (username: string): Promise<WithId<Document> | null> => {
    const usersCollection = <Collection<Document>> await getCollection('users');
    const candidates = [...new Set([username, username.trim()])];
    for (const candidate of candidates) {
        const user = await usersCollection.findOne({ username: candidate })
            ?? await usersCollection.findOne({ username: candidate }, { collation: USERNAME_COLLATION });
        if (user) return user;
    }
    return null;
}

// A User as the admin users screen shows it: no password or other private fields.
export interface AdminView {
    _id: string,
    username: string,
    settings: Document,
    isAdmin: boolean,
    mustChangePassword: boolean
}

const ADMIN_VIEW_PROJECTION = { username: 1, settings: 1, isAdmin: 1, mustChangePassword: 1 };

const toAdminView = (user: Document): AdminView => ({
    _id: user._id.toString(),
    username: user.username,
    settings: user.settings,
    isAdmin: !!user.isAdmin,
    mustChangePassword: !!user.mustChangePassword
});

export const listAdminViews = async (): Promise<AdminView[]> => {
    const usersCollection = <Collection<Document>> await getCollection('users');
    const users = await usersCollection.find({}, { projection: ADMIN_VIEW_PROJECTION }).toArray();
    return users.map(toAdminView);
}

export const getAdminView = async (userID: ObjectId): Promise<AdminView | null> => {
    const usersCollection = <Collection<Document>> await getCollection('users');
    const user = await usersCollection.findOne({ _id: userID }, { projection: ADMIN_VIEW_PROJECTION });
    return user ? toAdminView(user) : null;
}

// Grants or revokes Admin rights. Returns false when no User has that _id.
export const setAdmin = async (userID: ObjectId, isAdmin: boolean): Promise<boolean> => {
    const usersCollection = <Collection<Document>> await getCollection('users');
    const { matchedCount } = await usersCollection.updateOne({ _id: userID }, { $set: { isAdmin } });
    return matchedCount > 0;
}
