import { ObjectId } from "mongodb";

export default interface SessionDB {
    _id: ObjectId,
    userId: ObjectId,
    tokenHash: string,
    previousTokenHash: string | null,
    rotatedAt: Date | null,
    createdAt: Date,
    lastUsedAt: Date,
    expiresAt: Date,
    userAgent: string
}
