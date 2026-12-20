import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";
import { UserJwt } from "../interfaces/UserJwt";
import logger from "../logger";
import { ACCESS_TOKEN_AUDIENCE } from "../util/accessToken";
import { codexIssuer } from "../util/issuer";
import { SIGNING_ALGORITHM, signingKeys } from "../util/signingKeys";

declare global {
  namespace Express {
    interface User {
      _id: ObjectId,
      username: string,
      sid?: string,
      mustChangePassword?: boolean
    }
  }
}

// While a user holds a temporary password, these are the only authenticated endpoints they can use.
// Sign-in, refresh and single-Session sign-out don't use verifyToken, so they need no entry here.
const ALLOWED_WHILE_PASSWORD_CHANGE_REQUIRED = new Set([
  '/api/auth/change-password',
  '/api/auth/signout-all',
]);

const verifyToken = (req: Request, res: Response, next: NextFunction) => {
  const token = req.headers["authorization"]?.split(' ')[1]; // ! strips the "Bearer" part

  if (! token) {
    return res.status(403).send("A token is required for authentication");
  }
  try {
    // Only RS256, only a key Codex holds (found by kid), only Codex's iss and aud, and no clock tolerance.
    const kid = jwt.decode(token, { complete: true })?.header.kid;
    const key = kid ? signingKeys().findByKid(kid) : undefined;
    if (! key) {
      throw new Error(kid ? `unknown kid '${kid}'` : 'token has no kid');
    }
    const jwtObj = jwt.verify(token, key.publicKey, {
      algorithms: [SIGNING_ALGORITHM],
      issuer: codexIssuer(),
      audience: ACCESS_TOKEN_AUDIENCE,
      clockTolerance: 0,
    });
    // don't think this should ever happen but alas types are screaming otherwise
    if (typeof jwtObj === "string") {
      return res.status(401).send("Invalid token"); 
    }

    const claims = <UserJwt> jwtObj;

    // A token without a usable sub (such as one in the old nested-user shape) names no User.
    if (typeof claims.sub !== "string" || ! ObjectId.isValid(claims.sub)) {
      throw new Error('token has no valid sub');
    }

    req.user = {
      _id: new ObjectId(claims.sub),
      username: claims.preferred_username,
      sid: claims.sid,
      mustChangePassword: claims.mustChangePassword === true
    };
  } catch (err) {
    logger.error({ error: err }, `JWT token is invalid`);
    return res.status(401).send("Invalid token");
  }

  if (req.user?.mustChangePassword && !ALLOWED_WHILE_PASSWORD_CHANGE_REQUIRED.has(req.baseUrl + req.path)) {
    logger.info({ method: req.method, url: req.originalUrl, userID: req.user._id, status: 403 }, `user '${req.user._id}' must change their password first`);
    return res.status(403).json({ code: "password_change_required" });
  }
  return next();
};

export default verifyToken;
  