import { Collection, Document } from "mongodb";
import bcrypt from 'bcrypt';
import { getCollection } from "../../../db/Mongo";
import { randint, randomChoice, randomColor } from "../../../util/util";
import RouteController from "../RouteController";
import ANIMALS from "../../../enum/ANIMALS";
import logger from "../../../logger";
import { validateNewPassword } from "../../../util/passwordPolicy";
import { isInstanceEmpty, signupAllowedBySetting } from "../../../services/signup";

export default class SignUpController extends RouteController {
    
    public async handleRequest () {
        const { username, password, salt } = this.req.body;

        if (salt !== "") {
            logger.warn({ username, salt, status: 400 }, `there seems to be a bot trying to register as '${username}'; aborting`);
            return this.res.status(400).send("Register failed. Try again later please.");
        }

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
        
        try {
            const hashedPassword = await bcrypt.hash(password, 10);
            const usersCollection = <Collection<Document>> await getCollection('users');
            var user = await usersCollection.insertOne({
                username: username,
                password: hashedPassword,
                settings: {
                    pfpID: randomChoice(ANIMALS),
                    pfpColor: randomColor()
                },
                campaigns: [],
                characters: [],
                isAdmin: isFirstUser
            });
        }
        catch (error) {
            logger.info({ error, username, status: 409 }, `user '${username}' already exists, aborting register`);
            return this.res.status(409).send("User already exists. Please login.");
        }

        if (isFirstUser) logger.info({ username }, `user '${username}' is the first User and becomes the Admin`);
        logger.info({ username, status: 201 }, `user '${username}' register success`);
        return this.res.status(201).json({
            message: 'Signup successful', 
            user: user
        });
    }
}