// The socket's side of authentication, kept free of socket.io and Svelte so it can be tested.
// The server reads the access token from the handshake's auth (never the query string or the refresh
// cookie) and refuses the connection with connect_error, whose data.code says why.

// socket.io-client's `auth` option as a function, so each (re)connect sends the token current at that moment.
export const handshakeAuth = (accessToken: () => string | undefined) =>
    (send: (data: { token?: string }) => void) => send({ token: accessToken() });

export interface SocketConnectErrorDeps {
    onPasswordChangeRequired: () => void;
}

export const createSocketConnectErrorHandler = (deps: SocketConnectErrorDeps) => (error: Error & { data?: any }) => {
    // as with the HTTP API: a refresh would return the same claim, so open the forced dialog instead
    if (error?.data?.code === 'password_change_required') {
        deps.onPasswordChangeRequired();
    }
};

// The server's answer to 'join-room'. It checks the joining User against the Campaign once, at join.
export type JoinRoomAck = { ok: true } | { ok: false, code: 'not_in_campaign' };

export interface JoinRoomAckDeps {
    onNotInCampaign: () => void;
}

export const createJoinRoomAckHandler = (deps: JoinRoomAckDeps) => (ack: JoinRoomAck) => {
    // 'in' rather than ok, as the client's tsconfig does not narrow on discriminants
    if ('code' in ack && ack.code === 'not_in_campaign') {
        deps.onNotInCampaign();
    }
};
