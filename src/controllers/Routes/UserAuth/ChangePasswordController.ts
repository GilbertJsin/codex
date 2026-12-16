import bcrypt from "bcrypt";
import { Response } from "express";
import { Collection, Document, ObjectId } from "mongodb";
import { getCollection } from "../../../db/Mongo";
import RouteController from "../RouteController";
import logger from "../../../logger";
import { revokeAllForUser } from "../../../services/sessions";
import { validateNewPassword } from "../../../util/passwordPolicy";

export default class ChangePasswordController extends RouteController {

    public async handleRequest(): Promise<Response | void> {
        const { currentPassword, newPassword } = this.req.body;
        const userID = this.req.user?._id;
        const sid = this.req.user?.sid;

        try {
            if (!sid) return this.res.status(401).send('Invalid token');

            const policyError = validateNewPassword(newPassword);
            if (policyError) return this.res.status(400).send(policyError);
            if (newPassword === currentPassword) {
                return this.res.status(400).send('New password must be different from the current password');
            }

            logger.info({ userID }, `user '${userID}' attempting to change password`);

            const usersCollection = <Collection<Document>> await getCollection('users');
            const user = await usersCollection.findOne({ _id: userID });

            // bcrypt.compare throws on a missing value, so check the type first
            if (!user || typeof currentPassword !== 'string' || !await bcrypt.compare(currentPassword, user.password)) {
                logger.warn({ userID, status: 400 }, `user '${userID}' failed changing password: current password is incorrect`);
                return this.res.status(400).send('Current password is incorrect');
            }

            const password = await bcrypt.hash(newPassword, 10);
            await usersCollection.updateOne({ _id: user._id }, { $set: { password }, $unset: { mustChangePassword: "" }});
            await revokeAllForUser(user._id, new ObjectId(sid));

            logger.info({ userID, status: 204 }, `user '${userID}' changed password successfully`);
            return this.res.status(204).end();
        }
        catch (error) {
            logger.warn({ error, userID, status: 500 }, `user '${userID}' failed changing password`);
            return this.res.status(500).send('Password change failed.');
        }
    }
}
