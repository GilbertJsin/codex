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
    userAgent: string,
    // Torchlit's refresh token for this Session (docs/adr/0003): absent until a Torchlit Sign-in joins it,
    // rotated on every use like tokenHash, with the same grace window
    torchlitTokenHash?: string | null,
    torchlitPreviousTokenHash?: string | null,
    torchlitRotatedAt?: Date | null
}
