import bcrypt from 'bcrypt';
import { Response } from "express";
import { Collection, Document } from "mongodb";
import { getCollection } from "../../../db/Mongo";
import logger from "../../../logger";
import { ADMIN_VIEW_PROJECTION, createUser, toAdminView, UsernameTakenError } from "../../../services/users";
import { validateNewPassword } from "../../../util/passwordPolicy";
import RouteController from "../RouteController";

// Account Creation: an Admin creates a User with a Temporary Password, which the User must replace
// through a Password Change before anything else. The new User is never an Admin; promotion is a separate step.
export default class CreateUserController extends RouteController {

    public async handleRequest(): Promise<void | Response<any, Record<string, any>>> {
        const userID = this.req.user?._id;
        const { temporaryPassword } = this.req.body;
        const username = typeof this.req.body.username === 'string' ? this.req.body.username.trim() : '';

        try {
            if (!username) return this.res.status(400).send('Username is required');

            const policyError = validateNewPassword(temporaryPassword);
            if (policyError) return this.res.status(400).send(policyError);

            const hashedPassword = await bcrypt.hash(temporaryPassword, 10);
            const newUserID = await createUser({ username, hashedPassword, isAdmin: false, mustChangePassword: true });
            const usersCollection = <Collection<Document>> await getCollection('users');
            const created = await usersCollection.findOne({ _id: newUserID }, { projection: ADMIN_VIEW_PROJECTION });

            logger.info({ userID, newUserID, username, status: 201 }, `admin '${userID}' created user '${username}'`);
            return this.res.status(201).json({ user: toAdminView(created!) });
        }
        catch (error) {
            if (error instanceof UsernameTakenError) {
                logger.info({ userID, username, status: 409 }, `admin '${userID}' tried to create existing user '${username}'`);
                return this.res.status(409).send('A user with this username already exists.');
            }
            logger.error({ error, userID, username, status: 500 }, `admin '${userID}' failed to create user '${username}'`);
            return this.res.status(500).end();
        }
    }

}
