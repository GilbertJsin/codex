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
// 'failed' means it could not check, which says nothing about whether the User is in the Campaign.
export type JoinRoomAck = { ok: true } | { ok: false, code: 'not_in_campaign' | 'failed' };

export interface JoinRoomAckDeps {
    onNotInCampaign: () => void;
    onFailed: () => void;
}

// How long to wait before joining again when the server could not check the join.
export const JOIN_RETRY_MS = 3000;

export const createJoinRoomAckHandler = (deps: JoinRoomAckDeps) => (ack: JoinRoomAck) => {
    // 'in' rather than ok, as the client's tsconfig does not narrow on discriminants
    if ('code' in ack && ack.code === 'not_in_campaign') {
        deps.onNotInCampaign();
    }
    else if ('code' in ack && ack.code === 'failed') {
        deps.onFailed();
    }
};

// The few parts of socket.io-client's Socket that wireCampaignSocket uses.
export interface CampaignSocket {
    on(event: string, listener: (...args: any[]) => void): unknown;
    emit(event: string, ...args: any[]): unknown;
    connect(): unknown;
    disconnect(): unknown;
}

export interface CampaignSocketDeps extends SocketConnectErrorDeps, Omit<JoinRoomAckDeps, 'onFailed'> {
    roomID: string;
    // the existing refresh flow; true if it got a new access token
    refresh: () => Promise<boolean>;
    onSignedOut: () => void;
}

// Keeps a Campaign socket in its Campaign's room for as long as the User stays signed in.
// When the server ends the socket because its access token expired (it says 'token-expired' first), or refuses a
// connect with invalid_token, the client refreshes once and connects again; if the refresh fails it signs out.
// Any other server-side disconnect, such as the Session ending, is final.
// Every connect joins the Campaign's room again: the server keeps nothing else per socket. A join the server could not
// check is tried again until it can.
// The socket ends for good when the Campaign screen closes it, or when the User is no longer in the Campaign (refused at
// join, kicked, or the Campaign deleted), so an old socket never refreshes or joins again behind another screen.
export const wireCampaignSocket = (socket: CampaignSocket, deps: CampaignSocketDeps) => {
    let tokenExpired = false;
    // set by a refresh, cleared by the connect it leads to: a token refused straight after a refresh means signing out
    let refreshed = false;
    let closed = false;
    // refused until the User has done the forced Password Change; passwordChanged connects again
    let awaitingPasswordChange = false;

    // set while waiting to join again after a join the server could not check
    let joinRetry: ReturnType<typeof setTimeout> | undefined;

    const close = () => {
        closed = true;
        clearTimeout(joinRetry);
        socket.disconnect();
    };

    const notInCampaign = () => {
        close();
        deps.onNotInCampaign();
    };

    const join = () => {
        socket.emit('join-room', { roomID: deps.roomID }, createJoinRoomAckHandler({
            onNotInCampaign: notInCampaign,
            onFailed: () => {
                if (!closed) joinRetry = setTimeout(join, JOIN_RETRY_MS);
            },
        }));
    };

    const refreshAndReconnect = async () => {
        refreshed = true;
        const refreshedToken = await deps.refresh();
        if (closed) {
            return;
        }
        if (refreshedToken) {
            socket.connect();
        }
        else {
            close();
            deps.onSignedOut();
        }
    };

    socket.on('connect', () => {
        awaitingPasswordChange = false;
        tokenExpired = false;
        refreshed = false;
        join();
    });

    // the server has taken this socket out of the Campaign's room; there is nothing left to show
    socket.on('kicked-from-campaign', notInCampaign);
    socket.on('campaign-deleted', notInCampaign);

    socket.on('token-expired', () => {
        tokenExpired = true;
    });

    socket.on('disconnect', (reason: string) => {
        // the next connect joins anyway
        clearTimeout(joinRetry);
        if (tokenExpired && reason === 'io server disconnect') {
            refreshAndReconnect();
        }
    });

    const onRefused = createSocketConnectErrorHandler(deps);
    socket.on('connect_error', (error: Error & { data?: any }) => {
        onRefused(error);
        if (error?.data?.code === 'password_change_required') {
            awaitingPasswordChange = true;
        }
        if (error?.data?.code !== 'invalid_token') {
            return;
        }
        if (refreshed) {
            close();
            deps.onSignedOut();
        }
        else {
            refreshAndReconnect();
        }
    });

    return {
        // the first connect; nothing once closed, as the screen may be gone by the time it is ready to connect
        connect: () => {
            if (!closed) socket.connect();
        },
        close,
        // the forced Password Change is done and the access token is a clean one: connect again if it was refused for it
        passwordChanged: () => {
            if (awaitingPasswordChange && !closed) {
                awaitingPasswordChange = false;
                socket.connect();
            }
        },
    };
};
