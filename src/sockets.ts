import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";
import { Server, Socket } from "socket.io";
import SocketsController from "./controllers/SocketsIO/SocketsController";
import logger from "./logger";
import { onCampaignRemoval } from "./services/campaignRemovals";
import { sessionExists } from "./services/sessions";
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
    // verifyAccessToken has checked it, so exp is there and still to come
    const exp = (<jwt.JwtPayload> jwt.decode(token)).exp;
    if (typeof exp !== 'number') {
        throw new Error('token has no exp');
    }
    return { ...user, sid: user.sid, exp };
};

const authenticate = async (socket: Socket, next: (err?: Error) => void) => {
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
    // Unlike the HTTP API, nothing a socket does is allowed while the User holds a Temporary Password.
    if (user.mustChangePassword) {
        logger.info({ userID: user._id }, `socket refused: user '${user._id}' must change their password first`);
        return next(refusal('password_change_required'));
    }
    const socketUser: SocketUser = { _id: user._id, username: user.username, sid: user.sid };
    socket.data.user = socketUser;
    // when the token expires, in seconds since the epoch
    socket.data.exp = user.exp;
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
        // the Session may have ended while the handshake was checked, before the socket was in its room to be disconnected
        sessionExists(user.sid).then(exists => {
            if (!exists) socket.disconnect(true);
        }, err => logger.error({ error: err }, `could not check session '${user.sid}' of a new socket`));

        // A socket lasts no longer than its access token. It is told why first, so the client can tell this apart
        // from a Session ending (after which it must not reconnect), refresh, and reconnect with a new token.
        const expiry = setTimeout(() => {
            socket.emit('token-expired');
            socket.disconnect(true);
        }, <number> socket.data.exp * 1000 - Date.now());
        socket.on('disconnect', () => clearTimeout(expiry));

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
