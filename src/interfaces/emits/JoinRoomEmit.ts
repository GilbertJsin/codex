// The User joining is the socket's own (socket.data.user), never one named in the payload.
export default interface JoinRoomEmit {
    roomID: string;
}

// The answer to 'join-room', through its acknowledgement callback.
export type JoinRoomAck = { ok: true } | { ok: false, code: 'not_in_campaign' | 'failed' };
