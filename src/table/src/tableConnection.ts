// A table screen's live connection (docs/adr/0005), kept free of socket.io and React so it can be tested.
// It joins one channel of the Campaign, takes a snapshot, applies the facts that follow, and takes a new snapshot
// whenever it reconnects or finds that it missed one. Like src/client/src/socketAuth.ts, it refreshes the access token
// when that is what ended or refused the socket; any other disconnect by the server means the Session is over.
import type { Refreshed } from './api';
import type { DisplayView, MapGrid, TableAnswer, TableChannel, TableOn, TableSnapshot } from '../../interfaces/TableEvents';

const ANSWER_WITHIN = 5000;

// The few parts of socket.io-client's Socket that this uses.
export interface TableSocket {
    on(event: string, listener: (...args: any[]) => void): unknown;
    timeout(ms: number): { emit(event: string, data: object, answered: (error: Error | null, answer: any) => void): unknown };
    connect(): unknown;
    disconnect(): unknown;
    // false once socket.io won't reconnect by itself
    active: boolean;
}

export interface TableView<State> {
    // null until the first snapshot, and again once the connection has ended
    state: State | null;
    // whether the state is up to date, rather than what was known when the connection dropped
    live: boolean;
}

export type TableEnd = 'signed-out' | 'not-available';

export interface TableConnectionDeps<Channel extends TableChannel> {
    campaignID: string;
    channel: Channel;
    refresh: () => Promise<Refreshed>;
    onChange: (view: TableView<TableOn[Channel]>) => void;
    onEnded: (reason: TableEnd) => void;
    // in ms
    retryAfter?: number;
}

export const connectTable = <Channel extends TableChannel>(
    socket: TableSocket,
    { campaignID, channel, refresh, onChange, onEnded, retryAfter = 2000 }: TableConnectionDeps<Channel>,
) => {
    type State = TableOn[Channel];

    let snapshot: TableSnapshot<State> | null = null;
    let live = false;
    let closed = false;
    let tokenExpired = false;
    // set by a refresh, cleared by the connect it leads to: a token refused straight after a refresh means signing out
    let refreshed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    // counts the connects, so that an answer from before the latest one is ignored
    let connection = 0;

    const changed = () => onChange({ state: snapshot && snapshot.state, live });

    const close = () => {
        closed = true;
        clearTimeout(retry);
        socket.disconnect();
    };

    const end = (reason: TableEnd) => {
        if (closed) return;
        close();
        snapshot = null;
        live = false;
        changed();
        onEnded(reason);
    };

    const later = (attempt: () => void) => {
        clearTimeout(retry);
        retry = setTimeout(() => { if (!closed) attempt(); }, retryAfter);
    };

    // Calls back rather than returning a promise: that would let a fact straight after the answer be handled before it.
    const ask = <Given>(event: string, data: object, answered: (answer: TableAnswer<Given>) => void) => {
        const askedOn = connection;
        socket.timeout(ANSWER_WITHIN).emit(event, data, (error, answer) => {
            if (!closed && askedOn === connection) answered(error ? { ok: false, code: 'failed' } : answer);
        });
    };

    // Facts are ignored until the snapshot is here: it includes every one that comes before it.
    const catchUp = () => {
        live = false;
        changed();
        ask<{ snapshot: TableSnapshot<State> }>('get-snapshot', {}, (answer) => {
            if (!answer.ok) return later(join);
            snapshot = answer.snapshot;
            live = true;
            changed();
        });
    };

    const join = () => {
        ask('join-table', { campaignID, channel }, (answer) => {
            // already_joined: the answer to an earlier try was lost
            if (answer.ok || answer.code === 'already_joined') catchUp();
            else if (answer.code === 'not_available') end('not-available');
            else later(join);
        });
    };

    const receive = (seq: number, next: (state: State) => State) => {
        if (closed || !live || !snapshot || seq <= snapshot.seq) return;
        if (seq > snapshot.seq + 1) return catchUp();
        snapshot = { seq, state: next(snapshot.state) };
        changed();
    };

    const refreshAndConnect = async () => {
        const result = await refresh();
        if (closed) return;
        if (result === 'sign-in') return end('signed-out');
        // Codex can't be reached, which says nothing of the Session
        if (result === 'error') return later(refreshAndConnect);
        refreshed = true;
        socket.connect();
    };

    socket.on('connect', () => {
        connection++;
        clearTimeout(retry);
        tokenExpired = false;
        refreshed = false;
        join();
    });

    socket.on('map-shown', (fact: TableSnapshot<State>) => receive(fact.seq, () => fact.state));
    socket.on('grid-changed', (fact: { seq: number, grid: MapGrid }) =>
        receive(fact.seq, state => ({ ...state, shownMap: state.shownMap && { ...state.shownMap, grid: fact.grid } })));
    socket.on('view-changed', (fact: { seq: number, view: DisplayView }) =>
        receive(fact.seq, state => ({ ...state, shownMap: state.shownMap && { ...state.shownMap, view: fact.view } })));
    socket.on('display-connected', (fact: { seq: number, connected: boolean }) =>
        receive(fact.seq, state => ({ ...state, displayConnected: fact.connected })));

    socket.on('campaign-deleted', () => end('not-available'));
    socket.on('kicked-from-campaign', () => end('not-available'));
    socket.on('token-expired', () => { tokenExpired = true; });

    socket.on('disconnect', (reason: string) => {
        if (closed) return;
        clearTimeout(retry);
        live = false;
        changed();
        if (reason !== 'io server disconnect') return;
        if (tokenExpired) refreshAndConnect();
        else end('signed-out');
    });

    socket.on('connect_error', (error: Error & { data?: { code?: string } }) => {
        if (closed) return;
        const code = error.data?.code;
        if (code === 'password_change_required' || (code === 'invalid_token' && refreshed)) end('signed-out');
        else if (code === 'invalid_token') refreshAndConnect();
        else {
            // Codex couldn't be reached, perhaps for longer than the refreshed token lasts
            refreshed = false;
            if (!socket.active) later(() => socket.connect());
        }
    });

    // True once it is done.
    const request = (event: string, data: object) => new Promise<boolean>((resolve) => {
        socket.timeout(ANSWER_WITHIN).emit(event, data, (error, answer) => resolve(!error && answer.ok));
    });

    socket.connect();

    return {
        close,
        // The Campaign Owner's only, all of these; null to show no map any more.
        showMap: (mapID: string | null) => request('show-map', { mapID }),
        setGrid: (mapID: string, grid: MapGrid) => request('set-grid', { mapID, grid }),
        setView: (mapID: string, view: DisplayView) => request('set-view', { mapID, view }),
    };
};

export type TableConnection = ReturnType<typeof connectTable>;
