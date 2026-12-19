import { Response } from "express";
import logger from "../../../logger";
import { listAdminViews } from "../../../services/users";
import RouteController from "../RouteController";

export default class ListUsersController extends RouteController {

    public async handleRequest(): Promise<void | Response<any, Record<string, any>>> {
        const userID = this.req.user?._id;

        try {
            const users = await listAdminViews();

            logger.info({ userID, status: 200 }, `admin '${userID}' listed users`);
            return this.res.status(200).send({
                users
            });
        }
        catch (error) {
            logger.error({ error, userID, status: 500 }, `admin '${userID}' failed to list users`);
            return this.res.status(500).end();
        }
    }
}
