import { ObjectId } from "mongodb";
import SocketsController from "./controllers/SocketsIO/SocketsController";
import TableController, { TableIO, TableSocket } from "./controllers/SocketsIO/TableController";
import SocketIO, { CodexSocket, dataOf, SocketUser } from "./interfaces/SocketIO";
import logger from "./logger";
import { onCampaignRemoval } from "./services/campaignRemovals";
import { onMapKindChange } from "./services/mapKindChanges";
import { onMapRemoval } from "./services/mapRemovals";
import { sessionExists } from "./services/sessions";
import { onSessionsEnded } from "./services/sessionsEnded";
import { verifyAccessToken } from "./util/verifyAccessToken";

// Why a socket's handshake was refused; the client sees it as connect_error's data.code.
export type SocketAuthErrorCode = 'invalid_token' | 'password_change_required';

const refusal = (code: SocketAuthErrorCode) => Object.assign(new Error(code), { data: { code } });

// The token a socket sends in its handshake, as `auth: { token }`, checked by the same rules as the HTTP API.
// Throws if it is missing or not valid.
const userFromHandshake = (socket: CodexSocket) => {
    const token = socket.handshake.auth?.token;
    if (typeof token !== 'string') {
        throw new Error('handshake has no token');
    }
    const { user, exp } = verifyAccessToken(token);
    if (typeof user.sid !== 'string') {
        throw new Error('token has no sid');
    }
    if (exp === undefined) {
        throw new Error('token has no exp');
    }
    return { ...user, sid: user.sid, exp };
};

const authenticate = async (socket: CodexSocket, next: (err?: Error) => void) => {
    let user: ReturnType<typeof userFromHandshake>;
    try {
        user = userFromHandshake(socket);
    } catch (err) {
        logger.info({ error: err }, `socket refused: invalid token`);
        return next(refusal('invalid_token'));
    }
    // a token outlives its Session by up to its 600 s; once the Session has ended, so has the socket access it gave
    let exists: boolean;
    try {
        exists = await sessionExists(user.sid);
    } catch (err) {
        logger.error({ error: err }, `socket refused: could not look up session '${user.sid}'`);
        return next(new Error('could not check the session'));
    }
    if (!exists) {
        logger.info({ userID: user._id, sid: user.sid }, `socket refused: session '${user.sid}' has ended`);
        return next(refusal('invalid_token'));
    }
    // A User who holds a Temporary Password gets no socket until they have made the Password Change.
    if (user.mustChangePassword) {
        logger.info({ userID: user._id }, `socket refused: user '${user._id}' must change their password first`);
        return next(refusal('password_change_required'));
    }
    const socketUser: SocketUser = { _id: user._id, username: user.username, sid: user.sid };
    socket.data.user = socketUser;
    socket.data.exp = user.exp;
    return next();
};

// Rooms that reach every socket of one User, or of one Session, whatever Campaign rooms they are in.
export const userRoom = (userID: ObjectId | string) => `user:${userID.toString()}`;
export const sessionRoom = (sid: string) => `session:${sid}`;

// The sockets these Users have in the Campaign's room (whose name is the Campaign id): every Session each has open there.
export const socketsInCampaignRoom = async (io: SocketIO, campaignID: string, userIDs: string[]) => {
    if (userIDs.length === 0) {
        return [];
    }
    const sockets = await io.in(userIDs.map(userRoom)).fetchSockets();
    return sockets.filter(socket => socket.rooms.has(campaignID));
};

export const setUpSockets = (io: SocketIO) => {
    const socketsController = new SocketsController(io);
    // the same server, seen with the table events' types
    const tableController = new TableController(<TableIO> <unknown> io);
    io.use(authenticate);

    // A Session's sockets end with it. The client does not reconnect after a server-side disconnect.
    onSessionsEnded(sessionIds => {
        logger.info({ sessionIDs: sessionIds }, `disconnecting the sockets of ended sessions`);
        io.in(sessionIds.map(sessionRoom)).disconnectSockets(true);
    });

    // Whoever is removed from a Campaign is told, and taken out of its room (whose name is the Campaign id).
    // They stay connected; joining again is refused, as they are no longer the Campaign Owner or a Player.
    onCampaignRemoval(async removal => {
        const { campaignID } = removal;
        if (removal.kind === 'campaign-deleted') {
            io.in(campaignID).emit('campaign-deleted', { campaignID });
            io.in(campaignID).socketsLeave(campaignID);
            return;
        }
        const kicked = await socketsInCampaignRoom(io, campaignID, [removal.playerID]);
        kicked.forEach(s => {
            s.emit('kicked-from-campaign', { campaignID });
            s.leave(campaignID);
        });
    });

    onCampaignRemoval(removal => tableController.peopleRemoved(removal));
    onMapKindChange(({ campaignID, mapID }) => tableController.mapKindChanged(campaignID, mapID));
    onMapRemoval(({ campaignID, mapID }) => tableController.mapRemoved(campaignID, mapID));

    io.on("connection", (socket) => {
        const { user, exp } = dataOf(socket);
        socket.join(userRoom(user._id));
        socket.join(sessionRoom(user.sid));
        // the Session may have ended while the handshake was checked, before the socket was in its room to be disconnected
        sessionExists(user.sid).then(exists => {
            if (!exists) socket.disconnect(true);
        }, err => logger.error({ error: err }, `could not check session '${user.sid}' of a new socket`));

        // A socket lasts no longer than its access token. It is told why first, so the client can tell this apart
        // from a Session ending (after which it must not reconnect), refresh, and reconnect with a new token.
        const expiry = setTimeout(() => {
            socket.emit('token-expired');
            socket.disconnect(true);
        }, exp * 1000 - Date.now());
        socket.on('disconnect', () => clearTimeout(expiry));

        tableController.listen(<TableSocket> <unknown> socket);

        socket.on('join-room', (data, ack) => {
            socketsController.joinRoom(socket, data, typeof ack === 'function' ? ack : () => {});
        });

        socket.on('chat-message', data => {
            socketsController.handleMessage(socket, data);
        });

        socket.on('change-character', data => {
            socketsController.changeCharacter(socket, data);
        });

        socket.on('add-character', data => {
            socketsController.addCharacter(socket, data);
        });

        socket.on('delete-character', data => {
            socketsController.deleteCharacter(socket, data);
        });
    });
};
