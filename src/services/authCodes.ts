import { ObjectId } from "mongodb";
import { getDb } from "../db/Mongo";
import AuthCodeDB from "../interfaces/AuthCodeDB";
import { generateToken, hashToken } from "./sessions";

export const AUTH_CODE_TTL_SECONDS = 60;

// What a one-time code was issued for: the token exchange (#22) checks the rest of the request against it.
export interface RedeemedAuthCode {
    sessionId: ObjectId,
    userId: ObjectId,
    clientId: string,
    redirectUri: string,
    codeChallenge: string
}

const authCodesCollection = async () =>
    (await getDb(process.env.MONGO_INITDB_DATABASE)).collection<AuthCodeDB>("authCodes");

// Stores only the code's hash, and returns the code itself once, for the redirect to Torchlit.
export const issueAuthCode = async (grant: RedeemedAuthCode): Promise<string> => {
    const authCodes = await authCodesCollection();
    const code = generateToken();
    await authCodes.insertOne({
        _id: new ObjectId(),
        codeHash: hashToken(code),
        ...grant,
        expiresAt: new Date(Date.now() + AUTH_CODE_TTL_SECONDS * 1000),
    });
    return code;
};

// Uses a code up: what it was issued for, or null if it was never issued, has expired or was already redeemed.
// Atomic, so of two requests racing with one code only one gets it. Redeeming doesn't touch the Session.
export const redeemAuthCode = async (code: string): Promise<RedeemedAuthCode | null> => {
    const authCodes = await authCodesCollection();
    const redeemed = await authCodes.findOneAndDelete({ codeHash: hashToken(code), expiresAt: { $gt: new Date() } });
    if (!redeemed.value) return null;
    const { sessionId, userId, clientId, redirectUri, codeChallenge } = redeemed.value;
    return { sessionId, userId, clientId, redirectUri, codeChallenge };
};
