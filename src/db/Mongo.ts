import { Collection, Db, Document, FindCursor, FindOptions, IndexDescription, IndexInformationOptions, IndexSpecification, MongoClient, ObjectId, WithId } from "mongodb";
import UserDB from "../interfaces/UserDB";
import logger from "../logger";

let _client: MongoClient;

export async function initConnection(mongoUrl: string, socketTimeoutMS: number = 360000): Promise<MongoClient> {
    return new Promise<MongoClient>((resolve, reject) => {
        _client = new MongoClient(mongoUrl, { socketTimeoutMS: socketTimeoutMS });
        _client.connect((error => {
            if (error != null) reject(error);
            resolve(_client);
        }));
    });
}

export async function getConnection() {
    return _client;
}

export async function closeConnection(): Promise<void> {
    await _client.close();
}

export async function getDb(dbName: string | undefined): Promise<Db> {
    return _client.db(dbName);
}

export async function collectionExists(collectionName: string, db: Db): Promise<boolean> {
    const targetCollections = await db.listCollections().toArray();
    const collections = targetCollections.find(collection => {
        return collection.name == collectionName;
    });

    return collections != null;
}

export async function createCollectionIfNotExists(
    collectionName: string, 
    database: Db, 
    indexSpec: IndexSpecification | null = null, 
    indexOptions: IndexDescription | {} = {}
    ): Promise<void> {
        const exists: boolean = await collectionExists(collectionName, database);
        
        if (!exists) {
            await database.createCollection(collectionName);
            if (indexSpec) await database.collection(collectionName).createIndex(indexSpec, indexOptions);
        }
}

export async function dropCollectionIfExists(collectionName: string, database: Db): Promise<void> {
    if (await collectionExists(collectionName, database)) {
        console.log(`[DB] Dropping ${collectionName} from ${printDatabase(database)}.`);
        await database.collection(collectionName).drop();
    }
}

/**
 * So, for some reason this one works, but!
 * if we were to use the insertOne function directly in the code with custom _id of a type different than the default ObjectId
 * it wouldn't even compile Typescript
 * praise the T, i guess
 */
export async function insertOne(document: Document, targetCollection: Collection){
    await targetCollection.insertOne(document);
}

export async function insertMany(documents: Document[], targetCollection: Collection): Promise<number> {
    const insertManyRes = await targetCollection.insertMany(documents);
    const inserted = insertManyRes.insertedCount;
    console.assert(inserted == documents.length);
    return inserted;
}

function printDatabase(database: Db) {
    return `${database.databaseName}`;
}

/**
 * returns an array of objects which have an id that is included in ids arg
 * @param ids 
 * @param collectionName
 * @param options - e.g. projection
 * @returns 
*/
export const getIdsFromCollection = async (ids: ObjectId[], collectionName: string, options: FindOptions | undefined = undefined) => {
    const db = await getDb(process.env.MONGO_INITDB_DATABASE);
    
    if (await collectionExists(collectionName, db)){
        const collection = db.collection(collectionName);
        return await collection.aggregate( [
            { "$match" : { "_id" : { "$in" : ids } } }, 
            { "$addFields" : { "__order" : { "$indexOfArray" : [ ids, "$_id" ] } } }, 
            { "$sort" : { "__order" : 1 } } 
        ]).toArray();
    };

    return;
}

export const getCollection = async(collectionName: string) => {
    const db = await getDb(process.env.MONGO_INITDB_DATABASE);
        
    if (await collectionExists(collectionName, db)){
        return db.collection(collectionName);
    }

    return;
}

export const getUserObj = async (userID: ObjectId | undefined) => {
    const usersCollection = <Collection<Document>> await getCollection('users');

    return <WithId<UserDB>> await usersCollection.findOne({ _id: userID});
}

// ! TODO - Remove after one run on prod, no need for it to be repeated
export const fixMissingMonstersArrays = async() => {
    const campaignsCollection = <Collection<Document>> await getCollection('campaigns');
    await campaignsCollection.updateMany({'monsters': {$exists : false}}, {$set: {'monsters': []}});
}

export const fixMissingSystem = async() => {
    const charactersCollection = <Collection<Document>> await getCollection('characters');
    await charactersCollection.updateMany({'system': {$exists : false}}, {$set: {'system': 'D&D 5E'}});
}

// Backfills isAdmin on existing users and, while no Admin exists, promotes the account whose _id is ADMIN_USER_ID.
// The admin is picked by _id, not username, so nobody can claim admin by signing up with a name.
// Once an Admin exists it promotes no one, so a demotion made on the admin screen survives a restart.
// Safe to run on every startup: it never demotes anyone, and it logs errors instead of crashing the server.
export const migrateAdminFlag = async() => {
    try {
        const usersCollection = <Collection<Document>> await getCollection('users');
        await usersCollection.updateMany({'isAdmin': {$exists : false}}, {$set: {'isAdmin': false}});

        const adminUserID = process.env.ADMIN_USER_ID;
        if (!adminUserID) {
            logger.info('ADMIN_USER_ID not set; skipping admin promotion');
            return;
        }
        if (!ObjectId.isValid(adminUserID)) {
            logger.warn(`admin migration: ADMIN_USER_ID '${adminUserID}' is not a valid ObjectId`);
            return;
        }
        if (await usersCollection.findOne({ 'isAdmin': true })) {
            logger.info('admin migration: an Admin already exists; skipping ADMIN_USER_ID promotion');
            return;
        }

        const result = await usersCollection.updateOne({ _id: new ObjectId(adminUserID) }, {$set: {'isAdmin': true}});
        if (result.matchedCount === 0) {
            logger.warn(`admin migration: user '${adminUserID}' not found`);
        }
    } catch (error) {
        logger.error({ error }, 'admin migration failed');
    }
}

// Refresh tokens now live in the sessions collection; removes the old per-user field.
export const migrateRemoveRefreshToken = async() => {
    try {
        const usersCollection = <Collection<Document>> await getCollection('users');
        await usersCollection.updateMany({'refresh_token': {$exists : true}}, {$unset: {'refresh_token': ""}});
    } catch (error) {
        logger.error({ error }, 'refresh_token removal migration failed');
    }
}

// Usernames are stored as typed; only comparison ignores case. Strength 2 ignores case but not accents.
export const USERNAME_COLLATION = { locale: 'en', strength: 2 };

// Older databases have a case-sensitive username index under the same name; it has to be dropped before the new one can be built.
// If existing names already differ only by case the new index cannot be built, so the old one is kept and the clash is logged for an admin to fix.
export async function ensureUsernameIndex(db: Db): Promise<void> {
    const users = db.collection("users");
    const existing = (await users.indexes()).find(index => index.name === "username_1");
    const isCaseInsensitive = existing?.collation?.locale === USERNAME_COLLATION.locale
        && existing?.collation?.strength === USERNAME_COLLATION.strength;
    if (isCaseInsensitive) return;

    const clashes = await findUsernameCaseClashes(users);
    if (clashes.length > 0) {
        logger.error({ clashes }, 'usernames differ only by case; keeping the case-sensitive username index until they are renamed');
        return;
    }

    if (existing) await users.dropIndex("username_1");
    await users.createIndex({ "username": 1 }, { unique: true, collation: USERNAME_COLLATION });
}

const findUsernameCaseClashes = async (users: Collection<Document>): Promise<string[][]> => {
    const groups = await users.aggregate([
        { $group: { _id: "$username", names: { $push: "$username" }, count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } },
    ], { collation: USERNAME_COLLATION }).toArray();

    return groups.map(group => (<string[]> group.names).sort()).sort((a, b) => a[0].localeCompare(b[0]));
}

export async function setUpDB() {
    await initConnection(<string>process.env.MONGO_URL);
    const db = await getDb(process.env.MONGO_INITDB_DATABASE);
    await createCollectionIfNotExists("users", db);
    await createCollectionIfNotExists("campaigns", db);
    await createCollectionIfNotExists("invites", db);
    await createCollectionIfNotExists("characters", db);
    await createCollectionIfNotExists("monsters", db);
    await createCollectionIfNotExists("sessions", db);
    await createCollectionIfNotExists("authCodes", db);
    await createCollectionIfNotExists("maps", db);
    await db.collection("maps").createIndex({ "campaignID": 1 });
    await ensureUsernameIndex(db);
    const sessions = db.collection("sessions");
    await sessions.createIndex({ "tokenHash": 1 }, { unique: true });
    await sessions.createIndex({ "previousTokenHash": 1 });
    await sessions.createIndex({ "userId": 1 });
    // Torchlit's refresh tokens (docs/adr/0003): only Sessions a Torchlit Sign-in joined have one
    await sessions.createIndex({ "torchlitTokenHash": 1 }, { unique: true, partialFilterExpression: { torchlitTokenHash: { $type: "string" } } });
    await sessions.createIndex({ "torchlitPreviousTokenHash": 1 }, { partialFilterExpression: { torchlitPreviousTokenHash: { $type: "string" } } });
    // TTL cleanup runs about once a minute, so queries in services/sessions.ts still check expiresAt themselves
    await sessions.createIndex({ "expiresAt": 1 }, { expireAfterSeconds: 0 });
    const authCodes = db.collection("authCodes");
    await authCodes.createIndex({ "codeHash": 1 }, { unique: true });
    // as for sessions, redeemAuthCode checks expiresAt itself: the sweep can be a minute late
    await authCodes.createIndex({ "expiresAt": 1 }, { expireAfterSeconds: 0 });
    await migrateAdminFlag();
    await migrateRemoveRefreshToken();
    // await fixMissingMonstersArrays();
    await fixMissingSystem();
}
