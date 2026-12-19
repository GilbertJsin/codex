import { Response } from "express";
import { ObjectId } from "mongodb";
import logger from "../../../logger";
import { setAdmin } from "../../../services/users";
import RouteController from "../RouteController";

// Grants or revokes Admin rights on another User. verifyAdmin reads isAdmin from the database,
// so the change applies on the target's next request.
export default class SetUserAdminController extends RouteController {

    public async handleRequest(): Promise<void | Response<any, Record<string, any>>> {
        const userID = this.req.user?._id;
        const { id } = this.req.params;
        const { isAdmin } = this.req.body;

        try {
            if (!ObjectId.isValid(id)) return this.res.status(400).send('Invalid user id');
            if (typeof isAdmin !== 'boolean') return this.res.status(400).send('isAdmin must be true or false');

            const targetID = new ObjectId(id);
            // no lockout: with self-demotion blocked, at least one Admin always remains
            if (userID && targetID.equals(userID)) {
                return this.res.status(400).send("You can't change your own admin rights.");
            }

            if (!await setAdmin(targetID, isAdmin)) {
                logger.info({ userID, targetID, status: 404 }, `admin '${userID}' tried to set admin rights on unknown user '${targetID}'`);
                return this.res.status(404).send('User not found');
            }

            logger.info({ userID, targetID, isAdmin, status: 204 }, `admin '${userID}' set isAdmin=${isAdmin} on user '${targetID}'`);
            return this.res.status(204).end();
        }
        catch (error) {
            logger.error({ error, userID, targetID: id, status: 500 }, `admin '${userID}' failed to set admin rights on user '${id}'`);
            return this.res.status(500).end();
        }
    }
}
