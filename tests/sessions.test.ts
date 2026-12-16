import { Collection, ObjectId } from 'mongodb';
import { getDb } from '../src/db/Mongo';
import SessionDB from '../src/interfaces/SessionDB';
import {
    createSession,
    hashToken,
    revokeAllForUser,
    revokeSession,
    rotateSession,
    ROTATION_GRACE_SECONDS,
    SESSION_TTL_DAYS,
} from '../src/services/sessions';
import { useTestDB } from './helpers';

useTestDB();

const sessionsCollection = async () =>
    <Collection<SessionDB>>(await getDb(process.env.MONGO_INITDB_DATABASE)).collection('sessions');

const DAY_MS = 24 * 60 * 60 * 1000;

describe('sessions', () => {
    beforeEach(async () => {
        await (await sessionsCollection()).deleteMany({});
    });

    it('creates a session that stores only the token hash', async () => {
        const userId = new ObjectId();
        const before = Date.now();

        const { sessionId, token } = await createSession(userId, 'jest-agent');

        const stored = await (await sessionsCollection()).findOne({ _id: sessionId });
        expect(stored).toMatchObject({
            userId,
            tokenHash: hashToken(token),
            previousTokenHash: null,
            rotatedAt: null,
            userAgent: 'jest-agent',
        });
        expect(JSON.stringify(stored)).not.toContain(token);
        expect(stored!.expiresAt.getTime()).toBeGreaterThanOrEqual(before + SESSION_TTL_DAYS * DAY_MS);
    });

    it('rotates a session to a new token and extends its expiry', async () => {
        const userId = new ObjectId();
        const { sessionId, token } = await createSession(userId, 'ua');
        const sessions = await sessionsCollection();
        await sessions.updateOne({ _id: sessionId }, { $set: { expiresAt: new Date(Date.now() + DAY_MS) } });

        const rotated = await rotateSession(token);

        expect(rotated).toEqual({ sessionId, userId, token: expect.any(String) });
        expect(rotated!.token).not.toBe(token);
        const stored = await sessions.findOne({ _id: sessionId });
        expect(stored!.tokenHash).toBe(hashToken(rotated!.token!));
        expect(stored!.previousTokenHash).toBe(hashToken(token));
        expect(stored!.rotatedAt).toBeInstanceOf(Date);
        expect(stored!.expiresAt.getTime()).toBeGreaterThan(Date.now() + (SESSION_TTL_DAYS - 1) * DAY_MS);

        // the new token keeps working
        expect(await rotateSession(rotated!.token!)).toMatchObject({ sessionId, userId });
    });

    it('accepts the old token inside the grace window without rotating again', async () => {
        const userId = new ObjectId();
        const { sessionId, token: oldToken } = await createSession(userId, 'ua');
        const tabA = await rotateSession(oldToken);

        const tabB = await rotateSession(oldToken);

        expect(tabB).toEqual({ sessionId, userId, token: null });
        // tab A's token is still the current one, not pushed into the grace slot
        const stored = await (await sessionsCollection()).findOne({ _id: sessionId });
        expect(stored!.tokenHash).toBe(hashToken(tabA!.token!));
        expect(stored!.previousTokenHash).toBe(hashToken(oldToken));
        expect(await rotateSession(tabA!.token!)).toMatchObject({ sessionId, token: expect.any(String) });
    });

    it('rejects the old token once the grace window has passed', async () => {
        const { sessionId, token: oldToken } = await createSession(new ObjectId(), 'ua');
        const rotated = await rotateSession(oldToken);
        const sessions = await sessionsCollection();
        await sessions.updateOne(
            { _id: sessionId },
            { $set: { rotatedAt: new Date(Date.now() - (ROTATION_GRACE_SECONDS + 1) * 1000) } },
        );

        expect(await rotateSession(oldToken)).toBeNull();
        // the current token is unaffected
        expect(await rotateSession(rotated!.token!)).toMatchObject({ sessionId });
    });

    it('returns null for an expired session, even before the TTL index removes it', async () => {
        const { sessionId, token } = await createSession(new ObjectId(), 'ua');
        await (await sessionsCollection()).updateOne({ _id: sessionId }, { $set: { expiresAt: new Date(Date.now() - 1000) } });

        expect(await rotateSession(token)).toBeNull();
    });

    it('returns null for an unknown token', async () => {
        expect(await rotateSession('not-a-real-token')).toBeNull();
    });

    it('revokeSession removes only the matching session', async () => {
        const userId = new ObjectId();
        const first = await createSession(userId, 'ua');
        const second = await createSession(userId, 'ua');

        await revokeSession(first.token);

        expect(await rotateSession(first.token)).toBeNull();
        expect(await rotateSession(second.token)).toMatchObject({ sessionId: second.sessionId });
        expect(await (await sessionsCollection()).countDocuments({})).toBe(1);
    });

    it('revokeSession also works with a token that was just rotated away', async () => {
        const { sessionId, token: oldToken } = await createSession(new ObjectId(), 'ua');
        await rotateSession(oldToken);

        await revokeSession(oldToken);

        expect(await (await sessionsCollection()).findOne({ _id: sessionId })).toBeNull();
    });

    it('revokeSession ignores an old token past the grace window', async () => {
        const { sessionId, token: oldToken } = await createSession(new ObjectId(), 'ua');
        await rotateSession(oldToken);
        const sessions = await sessionsCollection();
        await sessions.updateOne(
            { _id: sessionId },
            { $set: { rotatedAt: new Date(Date.now() - (ROTATION_GRACE_SECONDS + 1) * 1000) } },
        );

        await revokeSession(oldToken);

        expect(await sessions.findOne({ _id: sessionId })).not.toBeNull();
    });

    it('revokeAllForUser removes all of that user\'s sessions and no one else\'s', async () => {
        const userId = new ObjectId();
        const otherUserId = new ObjectId();
        await createSession(userId, 'ua');
        await createSession(userId, 'ua');
        const other = await createSession(otherUserId, 'ua');

        await revokeAllForUser(userId);

        const sessions = await sessionsCollection();
        expect(await sessions.countDocuments({ userId })).toBe(0);
        expect(await sessions.countDocuments({ _id: other.sessionId })).toBe(1);
    });

    it('revokeAllForUser keeps the excepted session', async () => {
        const userId = new ObjectId();
        const keep = await createSession(userId, 'ua');
        await createSession(userId, 'ua');
        await createSession(userId, 'ua');

        await revokeAllForUser(userId, keep.sessionId);

        const remaining = await (await sessionsCollection()).find({ userId }).toArray();
        expect(remaining.map(s => s._id)).toEqual([keep.sessionId]);
    });

    it('creates the session indexes on startup', async () => {
        const indexes = await (await sessionsCollection()).indexes();
        const byKey = Object.fromEntries(indexes.map(index => [Object.keys(index.key).join(','), index]));

        expect(byKey['tokenHash']).toMatchObject({ unique: true });
        expect(byKey['previousTokenHash']).toBeDefined();
        expect(byKey['previousTokenHash'].sparse).toBeUndefined();
        expect(byKey['userId']).toBeDefined();
        expect(byKey['expiresAt']).toMatchObject({ expireAfterSeconds: 0 });
    });
});
