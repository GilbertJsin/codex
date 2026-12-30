import { Server, Socket } from "socket.io";
import { DefaultEventsMap } from "socket.io/dist/typed-events";
import { TokenUser } from "../util/verifyAccessToken";
import { TableChannel } from "./TableEvents";

// The User on socket.data.user: who the socket's access token names, and the Session it was issued to.
export type SocketUser = Required<Pick<TokenUser, '_id' | 'username' | 'sid'>>;

// What the handshake (authenticate in sockets.ts) keeps on every socket it lets in.
export interface SocketData {
    user: SocketUser,
    // when the access token expires, in seconds since the epoch
    exp: number,
    // the Campaign's table channel it has joined, if any (TableController.ts)
    table?: { campaignID: string, channel: TableChannel },
}

type SocketIO = Server<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, SocketData>;
export type CodexSocket = Socket<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, SocketData>;

// What the handshake kept on the socket. Every socket past it has all of SocketData, so a connection handler can rely on it.
export const dataOf = (socket: { data: Partial<SocketData> }) => <SocketData> socket.data;

export default SocketIO;
