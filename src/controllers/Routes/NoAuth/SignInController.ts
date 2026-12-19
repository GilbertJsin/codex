import { Collection, Document, WithId } from "mongodb";
import { getCollection, USERNAME_COLLATION } from "../../../db/Mongo";
import UserDB from "../../../interfaces/UserDB";
import RouteController from "../RouteController";
import bcrypt from 'bcrypt';
import { Response } from "express";
import logger from "../../../logger";
import { createSession } from "../../../services/sessions";
import { signAccessToken } from "../../../util/accessToken";
import { setRefreshCookie } from "../../../util/refreshCookie";

export default class SignInController extends RouteController {
    
    public async handleRequest (): Promise<Response | void> {
        const { username, password, salt } = this.req.body;

        if (salt !== "") {
            logger.warn({ username, salt, status: 400 }, `there seems to be a bot trying to log in as '${username}'; aborting`);
            return this.res.status(400).send("Login failed. Try again later please.");
        }

        logger.info(`user '${username}' attempting to login`);

        try {
            const usersCollection = <Collection<Document>> await getCollection('users');
            const user = <WithId<UserDB>> await usersCollection.findOne({username: username}, { collation: USERNAME_COLLATION });

            if (! user) {
                logger.info({ username, status: 403 }, `user '${username}' was not found`);
                return this.res.status(403).send('Login failed.');
            }
            
            const isValidPassword = await bcrypt.compare(password, user.password);

            if (! isValidPassword) {
                logger.info({ username, status: 403 }, `incorrect password for user '${username}'`);
                return this.res.status(403).send('Login failed.');
            }

            const { sessionId, token } = await createSession(user._id, this.req.get('user-agent') ?? '');
            const accessToken = signAccessToken(user, sessionId);
            setRefreshCookie(this.res, token);

            logger.info({ username, status: 200 }, `user '${username}' login success`);
            return this.res.status(200).json({ accessToken, mustChangePassword: user.mustChangePassword === true });

        } catch (error) {
            logger.warn({ username, error, status: 403 }, `'fallback; ${username}' login failed`);
            return this.res.status(403).send('Login failed.');
        }
    }
}