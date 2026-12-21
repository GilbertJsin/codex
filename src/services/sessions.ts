import { createHash, randomBytes } from "crypto";
import { Filter, ObjectId } from "mongodb";
import { getDb } from "../db/Mongo";
import SessionDB from "../interfaces/SessionDB";
import { announceSessionsEnded } from "./sessionsEnded";

export const SESSION_TTL_DAYS = 90;
export const ROTATION_GRACE_SECONDS = 30;

export interface RotatedSession {
    sessionId: ObjectId,
    userId: ObjectId,
    // null means "issue an access token but leave the refresh cookie unchanged":
    // the caller used the previous token inside the grace window, and the current token was already handed out.
    token: string | null
}

const sessionsCollection = async () =>
    (await getDb(process.env.MONGO_INITDB_DATABASE)).collection<SessionDB>("sessions");

const expiryFrom = (now: Date) => new Date(now.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

export const hashToken = (token: string): string =>
    createHash("sha256").update(token).digest("hex");

export const generateToken = (): string =>
    randomBytes(32).toString("base64url");

// Only the hash is stored; the raw token goes back to the caller once.
export const createSession = async (userId: ObjectId, userAgent: string) => {
    const sessions = await sessionsCollection();
    const token = generateToken();
    const now = new Date();

    const { insertedId } = await sessions.insertOne({
        _id: new ObjectId(),
        userId,
        tokenHash: hashToken(token),
        previousTokenHash: null,
        rotatedAt: null,
        createdAt: now,
        lastUsedAt: now,
        expiresAt: expiryFrom(now),
        userAgent,
    });

    return { sessionId: insertedId, token };
};

// A Session holds two rotating refresh tokens: Codex's cookie one, and Torchlit's (docs/adr/0003).
// Each has its own stored fields; rotating, finding and revoking work the same for both.
interface RotatingTokenFields {
    current: "tokenHash" | "torchlitTokenHash",
    previous: "previousTokenHash" | "torchlitPreviousTokenHash",
    rotatedAt: "rotatedAt" | "torchlitRotatedAt"
}

const COOKIE_TOKEN: RotatingTokenFields = { current: "tokenHash", previous: "previousTokenHash", rotatedAt: "rotatedAt" };
const TORCHLIT_TOKEN: RotatingTokenFields = { current: "torchlitTokenHash", previous: "torchlitPreviousTokenHash", rotatedAt: "torchlitRotatedAt" };

const graceCutoff = (now: Date) => new Date(now.getTime() - ROTATION_GRACE_SECONDS * 1000);

// The previous token, used inside the grace window after it was rotated away.
const gracedFilter = (fields: RotatingTokenFields, hash: string, now: Date): Filter<SessionDB> =>
    <Filter<SessionDB>> { [fields.previous]: hash, [fields.rotatedAt]: { $gte: graceCutoff(now) } };

// The Session the token names: by its current token, or the previous one inside the grace window.
const namedByFilter = (fields: RotatingTokenFields, hash: string, now: Date): Filter<SessionDB> =>
    ({ $or: [<Filter<SessionDB>> { [fields.current]: hash }, gracedFilter(fields, hash, now)] });

const rotate = async (fields: RotatingTokenFields, token: string): Promise<RotatedSession | null> => {
    const sessions = await sessionsCollection();
    const hash = hashToken(token);
    const now = new Date();

    const newToken = generateToken();
    const rotated = await sessions.findOneAndUpdate(
        <Filter<SessionDB>> { [fields.current]: hash, expiresAt: { $gt: now } },
        { $set: {
            [fields.current]: hashToken(newToken),
            [fields.previous]: hash,
            [fields.rotatedAt]: now,
            lastUsedAt: now,
            expiresAt: expiryFrom(now),
        } },
    );
    if (rotated.value) return { sessionId: rotated.value._id, userId: rotated.value.userId, token: newToken };

    // The token was just rotated away (e.g. another tab refreshed first). Don't rotate again:
    // the current token is already with the winning request, so only record the use.
    const graced = await sessions.findOneAndUpdate(
        { ...gracedFilter(fields, hash, now), expiresAt: { $gt: now } },
        { $set: { lastUsedAt: now } },
    );
    if (graced.value) return { sessionId: graced.value._id, userId: graced.value.userId, token: null };

    return null;
};

// Ends the Session the token names, and announces it ended. Nothing happens for a token that names no Session.
const revokeBy = async (fields: RotatingTokenFields, token: string): Promise<void> => {
    const sessions = await sessionsCollection();
    const revoked = await sessions.findOneAndDelete(namedByFilter(fields, hashToken(token), new Date()));
    if (revoked.value) announceSessionsEnded([revoked.value._id.toString()]);
};

// Swaps the refresh cookie's token for a new one and extends the Session; inside the grace window
// the previous token gets token null. Null once the Session has ended.
export const rotateSession = (token: string): Promise<RotatedSession | null> => rotate(COOKIE_TOKEN, token);

// The Session a refresh cookie names, without rotating or extending it: its current token, or the one
// just rotated away inside the grace window (another tab refreshed first). Null if it has ended.
export const findSessionByCookieToken = async (token: string): Promise<{ sessionId: ObjectId, userId: ObjectId } | null> => {
    const sessions = await sessionsCollection();
    const now = new Date();
    const session = await sessions.findOne({ expiresAt: { $gt: now }, ...namedByFilter(COOKIE_TOKEN, hashToken(token), now) });
    return session ? { sessionId: session._id, userId: session.userId } : null;
};

export const revokeSession = (token: string): Promise<void> => revokeBy(COOKIE_TOKEN, token);

export const revokeAllForUser = async (userId: ObjectId, exceptSessionId?: ObjectId): Promise<void> => {
    const sessions = await sessionsCollection();
    const filter = exceptSessionId ? { userId, _id: { $ne: exceptSessionId } } : { userId };
    // Delete exactly the Sessions found, so the ones announced as ended are the ones that ended.
    const ids = (await sessions.find(filter, { projection: { _id: 1 } }).toArray()).map(session => session._id);
    if (ids.length === 0) return;
    await sessions.deleteMany({ _id: { $in: ids } });
    announceSessionsEnded(ids.map(id => id.toString()));
};

// Whether the Session an access token names (its sid) still exists: not signed out, revoked or expired.
export const sessionExists = async (sessionId: string): Promise<boolean> => {
    if (!ObjectId.isValid(sessionId)) return false;
    const sessions = await sessionsCollection();
    return (await sessions.countDocuments({ _id: new ObjectId(sessionId), expiresAt: { $gt: new Date() } }, { limit: 1 })) > 0;
};

// Gives a Session a new Torchlit refresh token (a Torchlit Sign-in joined it), replacing any it had,
// and counts as a use of the Session. Null if the Session has ended.
export const issueTorchlitToken = async (sessionId: ObjectId): Promise<string | null> => {
    const sessions = await sessionsCollection();
    const token = generateToken();
    const now = new Date();
    const updated = await sessions.findOneAndUpdate(
        { _id: sessionId, expiresAt: { $gt: now } },
        { $set: {
            [TORCHLIT_TOKEN.current]: hashToken(token),
            [TORCHLIT_TOKEN.previous]: null,
            [TORCHLIT_TOKEN.rotatedAt]: null,
            lastUsedAt: now,
            expiresAt: expiryFrom(now),
        } },
    );
    return updated.value ? token : null;
};

// Like rotateSession, for Torchlit's refresh token: swaps it for a new one and extends the Session.
// Inside the grace window the previous token gets token null (Torchlit keeps the one the winning request got).
// Null once the Session has ended.
export const rotateTorchlitToken = (token: string): Promise<RotatedSession | null> => rotate(TORCHLIT_TOKEN, token);

// Ends the Session a Torchlit refresh token names (its current one, or the previous one inside the grace window),
// and announces it ended. Nothing happens for a token that names no Session. For /api/auth/revoke (docs/adr/0003).
export const revokeSessionByTorchlitToken = (token: string): Promise<void> => revokeBy(TORCHLIT_TOKEN, token);
