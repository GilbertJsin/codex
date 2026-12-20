import { NextFunction, Request, Response } from "express";
import logger from "../logger";
import { AccessTokenAudience, ACCESS_TOKEN_AUDIENCE, TORCHLIT_AUDIENCE } from "../util/accessToken";
import { TokenUser, verifyAccessToken } from "../util/verifyAccessToken";

declare global {
  namespace Express {
    interface User extends TokenUser {}
  }
}

// While a user holds a temporary password, these are the only authenticated endpoints they can use.
// Sign-in, refresh and single-Session sign-out don't use verifyToken, so they need no entry here.
const ALLOWED_WHILE_PASSWORD_CHANGE_REQUIRED = new Set([
  '/api/auth/change-password',
  '/api/auth/signout-all',
]);

// Builds the auth middleware for endpoints that accept access tokens with an aud in `audiences`.
export const verifyTokenFor = (audiences: [AccessTokenAudience, ...AccessTokenAudience[]]) => (req: Request, res: Response, next: NextFunction) => {
  const token = req.headers["authorization"]?.split(' ')[1]; // ! strips the "Bearer" part

  if (! token) {
    return res.status(403).send("A token is required for authentication");
  }
  try {
    req.user = verifyAccessToken(token, audiences).user;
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

// The default: Codex's own access tokens only.
const verifyToken = verifyTokenFor([ACCESS_TOKEN_AUDIENCE]);

// For the few endpoints Torchlit calls (docs/adr/0003): Codex's tokens or Torchlit's.
export const verifyCodexOrTorchlitToken = verifyTokenFor([ACCESS_TOKEN_AUDIENCE, TORCHLIT_AUDIENCE]);

export default verifyToken;
  