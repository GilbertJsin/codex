import { ObjectId } from "mongodb";
import { Server, Socket } from "socket.io";
import SocketsController from "./controllers/SocketsIO/SocketsController";
import logger from "./logger";
import { onCampaignRemoval } from "./services/campaignRemovals";
import { onSessionsEnded } from "./services/sessionsEnded";
import { TokenUser, verifyAccessToken } from "./util/verifyAccessToken";

// The User on socket.data.user: who the socket's access token names, and the Session it was issued to.
export interface SocketUser {
    _id: ObjectId,
    username: string,
    sid: string,
}

// Why a socket's handshake was refused; the client sees it as connect_error's data.code.
export type SocketAuthErrorCode = 'invalid_token' | 'password_change_required';

const refusal = (code: SocketAuthErrorCode) => Object.assign(new Error(code), { data: { code } });

// The token a socket sends in its handshake, as `auth: { token }`, checked by the same rules as the HTTP API.
// Throws if it is missing or not valid.
const userFromHandshake = (socket: Socket) => {
    const token = socket.handshake.auth?.token;
    if (typeof token !== 'string') {
        throw new Error('handshake has no token');
    }
    const user = verifyAccessToken(token);
    if (typeof user.sid !== 'string') {
        throw new Error('token has no sid');
    }
    return { ...user, sid: user.sid };
};

const authenticate = (socket: Socket, next: (err?: Error) => void) => {
    let user: ReturnType<typeof userFromHandshake>;
    try {
        user = userFromHandshake(socket);
    } catch (err) {
        logger.info({ error: err }, `socket refused: invalid token`);
        return next(refusal('invalid_token'));
    }
    // Unlike the HTTP API, nothing a socket does is allowed while the User holds a Temporary Password.
    if (user.mustChangePassword) {
        logger.info({ userID: user._id }, `socket refused: user '${user._id}' must change their password first`);
        return next(refusal('password_change_required'));
    }
    const socketUser: SocketUser = { _id: user._id, username: user.username, sid: user.sid };
    socket.data.user = socketUser;
    return next();
};

// Rooms that reach every socket of one User, or of one Session, whatever Campaign rooms they are in.
export const userRoom = (userID: ObjectId | string) => `user:${userID.toString()}`;
export const sessionRoom = (sid: string) => `session:${sid}`;

export const setUpSockets = (io: Server) => {
    const socketsController = new SocketsController(io);
    io.use(authenticate);

    // A Session's game connections end with it. The client does not reconnect after a server-side disconnect.
    onSessionsEnded(sessionIds => {
        logger.info({ sessionIDs: sessionIds }, `disconnecting the sockets of ended sessions`);
        io.in(sessionIds.map(sessionRoom)).disconnectSockets(true);
    });

    // Whoever is removed from a Campaign is told, and taken out of its room (whose name is the Campaign id).
    // They stay connected; joining again is refused, as they are no longer the Owner or a Player.
    onCampaignRemoval(async removal => {
        const { campaignID } = removal;
        if (removal.kind === 'campaign-deleted') {
            io.in(campaignID).emit('campaign-deleted', { campaignID });
            io.in(campaignID).socketsLeave(campaignID);
            return;
        }
        const kicked = (await io.in(userRoom(removal.playerID)).fetchSockets()).filter(s => s.rooms.has(campaignID));
        kicked.forEach(s => {
            s.emit('kicked-from-campaign', { campaignID });
            s.leave(campaignID);
        });
    });

    io.on("connection", (socket) => {
        const user = <SocketUser> socket.data.user;
        socket.join(userRoom(user._id));
        socket.join(sessionRoom(user.sid));

        socket.on('join-room', (data, ack) => {
            socketsController.joinRoom(socket, data, typeof ack === 'function' ? ack : () => {});
        });

        socket.on('ack-join', data => {
            socketsController.ackUserJoin(socket, data);
        });

        socket.on('ack-owner-join', data => {
            socketsController.ackOwnerJoin(socket, data);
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
