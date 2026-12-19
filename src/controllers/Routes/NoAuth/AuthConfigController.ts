import { Response } from "express";
import RouteController from "../RouteController";
import logger from "../../../logger";
import { isSignupOpen } from "../../../services/signup";

// Unauthenticated: tells the sign-in page whether to offer Sign-up.
export default class AuthConfigController extends RouteController {

    public async handleRequest(): Promise<Response | void> {
        try {
            return this.res.status(200).json({ signupOpen: await isSignupOpen() });
        }
        catch (error) {
            logger.error({ error, status: 500 }, `reading the auth config failed`);
            return this.res.status(500).end();
        }
    }
}
