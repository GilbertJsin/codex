import bcrypt from 'bcrypt';
import RouteController from "../RouteController";
import logger from "../../../logger";
import { validateNewPassword } from "../../../util/passwordPolicy";
import { isInstanceEmpty, signupAllowedBySetting } from "../../../services/signup";
import { createUser, normalizeUsername, UsernameTakenError } from "../../../services/users";

export default class SignUpController extends RouteController {
    
    public async handleRequest () {
        const { password, salt } = this.req.body;
        const username = normalizeUsername(this.req.body.username);

        if (salt !== "") {
            logger.warn({ username, salt, status: 400 }, `there seems to be a bot trying to register as '${username}'; aborting`);
            return this.res.status(400).send("Register failed. Try again later please.");
        }

        if (!username) return this.res.status(400).send('Username is required');

        try {
            // the first User on an empty instance becomes the Admin, whatever ALLOW_SIGNUP says
            const isFirstUser = await isInstanceEmpty();
            if (!isFirstUser && !signupAllowedBySetting()) {
                logger.info({ username, status: 403 }, `user '${username}' register refused: Sign-up is closed`);
                return this.res.status(403).send("Sign-up is closed. Ask an Admin to create an account for you.");
            }

            const policyError = validateNewPassword(password);
            if (policyError) {
                logger.info({ username, status: 400 }, `user '${username}' register refused: ${policyError}`);
                return this.res.status(400).send(policyError);
            }

            logger.info({ username }, `user '${username}' attempting to register`);

            const hashedPassword = await bcrypt.hash(password, 10);
            const insertedId = await createUser({ username, hashedPassword, isAdmin: isFirstUser });

            if (isFirstUser) logger.info({ username }, `user '${username}' is the first User and becomes the Admin`);
            logger.info({ username, status: 201 }, `user '${username}' register success`);
            return this.res.status(201).json({
                message: 'Signup successful',
                user: { acknowledged: true, insertedId }
            });
        }
        catch (error) {
            if (error instanceof UsernameTakenError) {
                logger.info({ username, status: 409 }, `user '${username}' already exists, aborting register`);
                return this.res.status(409).send("User already exists. Please login.");
            }
            logger.error({ error, username, status: 500 }, `user '${username}' register failed`);
            return this.res.status(500).end();
        }
    }
}