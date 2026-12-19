import bcrypt from 'bcrypt';
import { Response } from "express";
import { Collection, Document, ObjectId } from "mongodb";
import { getCollection } from "../../../db/Mongo";
import logger from "../../../logger";
import { revokeAllForUser } from "../../../services/sessions";
import { validateNewPassword } from "../../../util/passwordPolicy";
import RouteController from "../RouteController";

export default class ResetUserPasswordController extends RouteController {

    public async handleRequest(): Promise<void | Response<any, Record<string, any>>> {
        const userID = this.req.user?._id;
        const { id } = this.req.params;
        const { temporaryPassword } = this.req.body;

        try {
            if (!ObjectId.isValid(id)) return this.res.status(400).send('Invalid user id');

            const targetID = new ObjectId(id);
            if (userID && targetID.equals(userID)) {
                return this.res.status(400).send('Use Change password for your own account.');
            }

            const policyError = validateNewPassword(temporaryPassword);
            if (policyError) return this.res.status(400).send(policyError);

            const usersCollection = <Collection<Document>> await getCollection('users');
            const password = await bcrypt.hash(temporaryPassword, 10);
            const { matchedCount } = await usersCollection.updateOne(
                { _id: targetID },
                { $set: { password, mustChangePassword: true } }
            );

            if (matchedCount === 0) {
                logger.info({ userID, targetID, status: 404 }, `admin '${userID}' tried to reset the password of unknown user '${targetID}'`);
                return this.res.status(404).send('User not found');
            }

            await revokeAllForUser(targetID);

            logger.info({ userID, targetID, status: 204 }, `admin '${userID}' reset the password of user '${targetID}'`);
            return this.res.status(204).end();
        }
        catch (error) {
            logger.error({ error, userID, targetID: id, status: 500 }, `admin '${userID}' failed to reset the password of user '${id}'`);
            return this.res.status(500).end();
        }
    }
}
