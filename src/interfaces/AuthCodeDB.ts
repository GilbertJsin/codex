import { ObjectId } from "mongodb";

// A one-time code from /api/auth/authorize, waiting for Torchlit to swap it at /api/auth/token (docs/adr/0003).
export default interface AuthCodeDB {
    _id: ObjectId,
    // sha256 of the code; the code itself only ever goes to Torchlit's redirect URI
    codeHash: string,
    // the Session the Torchlit Sign-in joins
    sessionId: ObjectId,
    userId: ObjectId,
    // PKCE S256 challenge the token request's code_verifier must match
    codeChallenge: string,
    redirectUri: string,
    clientId: string,
    expiresAt: Date
}
