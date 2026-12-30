import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";
import { UserJwt } from "../interfaces/UserJwt";
import { AcceptedAudiences, CODEX_AUDIENCE } from "./accessToken";
import { codexIssuer } from "./issuer";
import { SIGNING_ALGORITHM, signingKeys } from "./signingKeys";

// The User an access token names, as the HTTP API (req.user) and sockets (socket.data.user) see it.
export interface TokenUser {
  _id: ObjectId,
  username: string,
  sid?: string,
  mustChangePassword?: boolean
}

// A valid access token: the User it names, and when it expires (seconds since the epoch; every token Codex signs has one).
export interface VerifiedToken {
  user: TokenUser,
  exp: number | undefined
}

// The one place anything Codex signs is checked (docs/adr/0002): only RS256, only a key Codex holds (found by kid),
// only Codex's iss, only an aud in `audiences`, and no clock tolerance. Throws if the token is not valid.
export const verifySignedToken = (token: string, audiences: [string, ...string[]]): jwt.JwtPayload => {
  const kid = jwt.decode(token, { complete: true })?.header.kid;
  const key = kid ? signingKeys().findByKid(kid) : undefined;
  if (! key) {
    throw new Error(kid ? `unknown kid '${kid}'` : 'token has no kid');
  }
  const jwtObj = jwt.verify(token, key.publicKey, {
    algorithms: [SIGNING_ALGORITHM],
    issuer: codexIssuer(),
    audience: audiences,
    clockTolerance: 0,
  });
  if (typeof jwtObj === "string") {
    throw new Error('token payload is not an object');
  }
  return jwtObj;
};

// Checks an access token, for the HTTP API and for sockets alike, for one of `audiences` (Codex's own by default).
// Throws if the token is not valid.
export const verifyAccessToken = (token: string, audiences: AcceptedAudiences = [CODEX_AUDIENCE]): VerifiedToken => {
  const claims = <UserJwt> verifySignedToken(token, audiences);

  // A token without a usable sub (such as one in the old nested-user shape) names no User.
  if (typeof claims.sub !== "string" || ! ObjectId.isValid(claims.sub)) {
    throw new Error('token has no valid sub');
  }

  return {
    user: {
      _id: new ObjectId(claims.sub),
      username: claims.preferred_username,
      sid: claims.sid,
      mustChangePassword: claims.mustChangePassword === true
    },
    exp: typeof claims.exp === "number" ? claims.exp : undefined
  };
};
