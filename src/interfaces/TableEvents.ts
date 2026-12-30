// The events of the table screens (docs/adr/0005), written once: used by the server and, as types only, by src/table.
// A client sends requests, each answered through its acknowledgement; the server sends out what came of them as facts.

// Who a fact is for: what ADR 0005 calls an audience. The Tabletop Display gets the Players' copy of everything.
export type TableChannel = 'owner' | 'players' | 'display';

// Where a to-scale map's squares are, in pixels of its image and as decimals. It says nothing of the screen's size.
export interface MapGrid {
    // the corner of a square
    x: number,
    y: number,
    // of one square
    width: number,
    height: number,
    // whether the lines are drawn on the Tabletop Display, as many images have their own
    drawn: boolean,
    // #rrggbb
    colour: string,
    // of the lines, up to 1 for solid
    strength: number,
}

export interface ShownMap {
    id: string,
    // changes with the map's file, unlike imageUrl, which is a new short-lived link every time
    revision: string,
    imageUrl: string,
    // of the image, in pixels
    width: number,
    height: number,
    // null if it has none yet, and always for a fit-to-screen map
    grid: MapGrid | null,
}

// The state of a Campaign's table as Players may see it, on the Players' and Tabletop Display's channels.
export interface PlayersTable {
    shownMap: ShownMap | null,
}

export interface OwnerTable extends PlayersTable {
    displayConnected: boolean,
}

export interface TableOn {
    owner: OwnerTable,
    players: PlayersTable,
    display: PlayersTable,
}

// The current state, and the number of the last fact on the channel that it includes.
export interface TableSnapshot<State extends PlayersTable = PlayersTable> {
    seq: number,
    state: State,
}

export type TableRefusal =
    // not a request in the shape it should have
    | 'invalid_request'
    // no such Campaign, or not one this User may join on that channel
    | 'not_available'
    // a socket is on one channel, for as long as it lasts
    | 'already_joined'
    | 'not_joined'
    // not a request this channel may make
    | 'not_allowed'
    | 'no_such_map'
    // a fit-to-screen map has no grid
    | 'not_to_scale'
    // the server's own trouble; the same request may work later
    | 'failed';

export type TableAnswer<Given = {}> = ({ ok: true } & Given) | { ok: false, code: TableRefusal };

type Request<Data, Given = {}> = (data: Data, ack: (answer: TableAnswer<Given>) => void) => void;

export interface TableRequests {
    'join-table': Request<{ campaignID: string, channel: TableChannel }>,
    'get-snapshot': Request<{}, { snapshot: TableSnapshot<PlayersTable | OwnerTable> }>,
    // the Campaign Owner's only; null to show no map any more
    'show-map': Request<{ mapID: string | null }>,
    // the Campaign Owner's only; for any map of the Campaign, shown or not
    'set-grid': Request<{ mapID: string, grid: MapGrid }>,
}

// Every fact has its channel's next number: a number skipped is a fact missed, and get-snapshot catches up.
export interface TableFacts {
    // another map is shown, or none; everything on the table can change with it, so it is a new snapshot
    'map-shown': (fact: TableSnapshot<PlayersTable | OwnerTable>) => void,
    // of the map that is shown; nothing is sent for the others
    'grid-changed': (fact: { seq: number, grid: MapGrid }) => void,
    // the Campaign Owner's only
    'display-connected': (fact: { seq: number, connected: boolean }) => void,
}

// What the server says of the connection itself. These have no number.
export interface TableNotices {
    'token-expired': () => void,
    'campaign-deleted': (data: { campaignID: string }) => void,
    'kicked-from-campaign': (data: { campaignID: string }) => void,
}
