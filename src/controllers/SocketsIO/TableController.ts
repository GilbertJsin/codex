import { Collection, ObjectId } from "mongodb";
import { Server, Socket } from "socket.io";
import { DefaultEventsMap } from "socket.io/dist/typed-events";
import { getCollection } from "../../db/Mongo";
import Campaign from "../../interfaces/Campaign";
import MapDB from "../../interfaces/MapDB";
import { dataOf, SocketData } from "../../interfaces/SocketIO";
import { DisplayView, MapGrid, OwnerTable, PlayersTable, TableAnswer, TableChannel, TableFacts, TableNotices, TableRequests, TableSnapshot } from "../../interfaces/TableEvents";
import logger from "../../logger";
import { CampaignRemoval } from "../../services/campaignRemovals";
import { clearShownMap, findShownMap, setMapGrid, setMapView, setShownMap, unsetShownMap } from "../../services/maps";
import { CampaignRole, campaignRole } from "../../util/campaignRole";
import { mapFileUrl } from "../../util/mapFileLink";
import { mapGrid, mapView } from "../../util/mapGrid";
import { DataOf, TABLE_REQUESTS } from "../../util/tableRequests";
import { createTaskQueues } from "../../util/taskQueues";

export type TableIO = Server<TableRequests, TableFacts & TableNotices, DefaultEventsMap, SocketData>;
export type TableSocket = Socket<TableRequests, TableFacts & TableNotices, DefaultEventsMap, SocketData>;

const CHANNELS: TableChannel[] = ['owner', 'players', 'display'];

// Who may join each channel. The Tabletop Display is a window of the Campaign Owner's.
const JOINED_BY: Record<TableChannel, CampaignRole> = { owner: 'owner', players: 'player', display: 'owner' };

const channelRoom = (campaignID: string, channel: TableChannel) => `table:${campaignID}:${channel}`;

// What the server keeps in memory of a Campaign's table. A restart starts it again, but it also drops every socket,
// and each fetches a new snapshot when it is back.
interface LiveTable {
    seq: Record<TableChannel, number>,
    displayConnected: boolean,
}

// The table events (docs/adr/0005): takes the requests of the table screens and sends out the facts that come of them,
// a separate copy for each channel. Everything that touches one Campaign's table goes through its queue.
export default class TableController {
    private tables = new Map<string, LiveTable>();
    private inTurn = createTaskQueues();

    constructor(private io: TableIO) {}

    public listen(socket: TableSocket) {
        socket.on('join-table', (data, ack) => {
            const request = TABLE_REQUESTS['join-table'].safeParse(data);
            if (!request.success) return this.answer(ack, { ok: false, code: 'invalid_request' });
            this.handle(socket, 'join-table', request.data.campaignID, ack, () => this.join(socket, request.data));
        });
        this.onRequest(socket, 'get-snapshot', CHANNELS, (campaignID, channel) => this.getSnapshot(campaignID, channel));
        this.onRequest(socket, 'show-map', ['owner'], (campaignID, _, { mapID }) => this.showMap(campaignID, mapID));
        this.onRequest(socket, 'set-grid', ['owner'], (campaignID, _, { mapID, grid }) => this.setGrid(campaignID, mapID, grid));
        this.onRequest(socket, 'set-view', ['owner'], (campaignID, _, { mapID, view }) => this.setView(campaignID, mapID, view));

        socket.on('disconnect', () => {
            const joined = dataOf(socket).table;
            if (joined?.channel === 'display') this.inTurn(joined.campaignID, async () => this.updateDisplayConnected(joined.campaignID));
        });
    }

    // A deleted map is no longer shown.
    public async mapRemoved(campaignID: string, mapID: string) {
        await this.inTurn(campaignID, async () => {
            if (await unsetShownMap(new ObjectId(campaignID), new ObjectId(mapID))) this.publishShownMap(campaignID, null);
        });
    }

    // A shown map gains or loses its grid with its kind.
    public async mapKindChanged(campaignID: string, mapID: string) {
        await this.inTurn(campaignID, async () => {
            const map = await this.ifShown(campaignID, mapID);
            if (map) this.publishShownMap(campaignID, map);
        });
    }

    // Whoever is removed from the Campaign is told, and taken off its channels. In turn, so that a join being
    // checked meanwhile is over first and is undone too.
    public async peopleRemoved(removal: CampaignRemoval) {
        const { campaignID } = removal;
        await this.inTurn(campaignID, async () => {
            const sockets = await this.io.in(CHANNELS.map(channel => channelRoom(campaignID, channel))).fetchSockets();
            for (const socket of sockets) {
                const { user, table } = dataOf(socket);
                if (!table || (removal.kind === 'player-kicked' && user._id.toString() !== removal.playerID)) continue;
                socket.emit(removal.kind === 'campaign-deleted' ? 'campaign-deleted' : 'kicked-from-campaign', { campaignID });
                socket.leave(channelRoom(campaignID, table.channel));
                delete socket.data.table;
            }
            if (removal.kind === 'campaign-deleted') this.tables.delete(campaignID);
        });
    }

    // Takes a request from sockets on one of these channels, about the Campaign the socket has joined: it can't name another.
    private onRequest<Name extends Exclude<keyof TableRequests, 'join-table'>>(
        socket: TableSocket,
        name: Name,
        channels: TableChannel[],
        run: (campaignID: string, channel: TableChannel, data: DataOf<Name>) => Promise<TableAnswer<object>>,
    ) {
        const listener = (data: unknown, ack: unknown) => {
            const joined = dataOf(socket).table;
            if (!joined) return this.answer(ack, { ok: false, code: 'not_joined' });
            if (!channels.includes(joined.channel)) {
                logger.info({ userID: dataOf(socket).user._id, ...joined, name }, `refused '${name}' from the ${joined.channel} channel`);
                return this.answer(ack, { ok: false, code: 'not_allowed' });
            }
            const request = TABLE_REQUESTS[name].safeParse(data);
            if (!request.success) return this.answer(ack, { ok: false, code: 'invalid_request' });

            this.handle(socket, name, joined.campaignID, ack, async () => {
                // taken off the channel while this waited its turn
                if (dataOf(socket).table !== joined) return { ok: false, code: 'not_joined' };
                return run(joined.campaignID, joined.channel, request.data);
            });
        };
        socket.on(name, <never> listener);
    }

    // Runs a request in its Campaign's turn. It is answered within that turn too, so a snapshot always reaches the
    // client before any fact that came after it.
    private handle(socket: TableSocket, name: string, campaignID: string, ack: unknown, run: () => Promise<TableAnswer<object>>) {
        this.inTurn(campaignID, async () => {
            try {
                this.answer(ack, await run());
            } catch (error) {
                logger.error({ userID: dataOf(socket).user._id, campaignID, error }, `failed to handle '${name}'`);
                this.answer(ack, { ok: false, code: 'failed' });
            }
        });
    }

    // The ack is whatever the client sent as its last argument, or nothing.
    private answer(ack: unknown, answer: TableAnswer<object>) {
        if (typeof ack === 'function') ack(answer);
    }

    // Checked only here: peopleRemoved takes a socket off its channel when its User is kicked or the Campaign deleted.
    private async join(socket: TableSocket, { campaignID, channel }: DataOf<'join-table'>): Promise<TableAnswer> {
        if (dataOf(socket).table) return { ok: false, code: 'already_joined' };

        const userID = dataOf(socket).user._id;
        const campaigns = <Collection<Campaign>> <unknown> await getCollection('campaigns');
        const campaign = await campaigns.findOne({ _id: new ObjectId(campaignID) }, { projection: { owner: 1, players: 1 } });
        if (campaignRole(campaign, userID) !== JOINED_BY[channel]) {
            logger.info({ userID, campaignID, channel }, `user '${userID}' refused the ${channel} channel of campaign '${campaignID}'`);
            return { ok: false, code: 'not_available' };
        }
        // gone while the Campaign was read: joining now would leave it in the room for good
        if (!socket.connected) return { ok: false, code: 'failed' };

        // a join to another Campaign, which has a queue of its own, got there first
        if (dataOf(socket).table) return { ok: false, code: 'already_joined' };

        socket.data.table = { campaignID, channel };
        socket.join(channelRoom(campaignID, channel));
        if (channel === 'display') this.updateDisplayConnected(campaignID);
        return { ok: true };
    }

    private async getSnapshot(campaignID: string, channel: TableChannel): Promise<TableAnswer<{ snapshot: TableSnapshot }>> {
        const shownMap = await findShownMap(new ObjectId(campaignID));
        return { ok: true, snapshot: { seq: this.table(campaignID).seq[channel], state: this.stateFor(channel, campaignID, shownMap) } };
    }

    private async showMap(campaignID: string, mapID: string | null): Promise<TableAnswer> {
        if (mapID === null) {
            await clearShownMap(new ObjectId(campaignID));
            this.publishShownMap(campaignID, null);
            return { ok: true };
        }
        const map = await setShownMap(new ObjectId(campaignID), new ObjectId(mapID));
        if (!map) return { ok: false, code: 'no_such_map' };
        this.publishShownMap(campaignID, map);
        return { ok: true };
    }

    private async setGrid(campaignID: string, mapID: string, grid: MapGrid): Promise<TableAnswer> {
        const result = await setMapGrid(new ObjectId(campaignID), new ObjectId(mapID), grid);
        if (result === 'no-map') return { ok: false, code: 'no_such_map' };
        if (result === 'not-to-scale') return { ok: false, code: 'not_to_scale' };

        if (await this.ifShown(campaignID, mapID)) this.publish(campaignID, (room, seq) => room.emit('grid-changed', { seq, grid }));
        return { ok: true };
    }

    private async setView(campaignID: string, mapID: string, view: DisplayView): Promise<TableAnswer> {
        const result = await setMapView(new ObjectId(campaignID), new ObjectId(mapID), view);
        if (result === 'no-map') return { ok: false, code: 'no_such_map' };
        if (result === 'not-to-scale') return { ok: false, code: 'not_to_scale' };
        if (result === 'no-grid') return { ok: false, code: 'no_grid' };

        if (await this.ifShown(campaignID, mapID)) this.publish(campaignID, (room, seq) => room.emit('view-changed', { seq, view }));
        return { ok: true };
    }

    private async ifShown(campaignID: string, mapID: string): Promise<MapDB | null> {
        const shown = await findShownMap(new ObjectId(campaignID));
        return shown?._id.toString() === mapID ? shown : null;
    }

    private table(campaignID: string): LiveTable {
        let table = this.tables.get(campaignID);
        if (!table) {
            table = { seq: { owner: 0, players: 0, display: 0 }, displayConnected: false };
            this.tables.set(campaignID, table);
        }
        return table;
    }

    // The channel's copy of the state. What only the Campaign Owner may see is added to theirs, never taken out of the others'.
    private stateFor(channel: TableChannel, campaignID: string, map: MapDB | null): PlayersTable | OwnerTable {
        const shownMap = map && {
            id: map._id.toString(),
            revision: map.revision,
            imageUrl: mapFileUrl(map, 'image'),
            width: map.width,
            height: map.height,
            grid: mapGrid(map),
            view: mapView(map),
        };
        return channel === 'owner' ? { shownMap, displayConnected: this.table(campaignID).displayConnected } : { shownMap };
    }

    private publishShownMap(campaignID: string, map: MapDB | null) {
        this.publish(campaignID, (room, seq, channel) => room.emit('map-shown', { seq, state: this.stateFor(channel, campaignID, map) }));
    }

    // Sends every channel its own copy of a fact, with its own next number.
    private publish(campaignID: string, send: (room: ReturnType<TableIO['to']>, seq: number, channel: TableChannel) => void) {
        for (const channel of CHANNELS) {
            send(this.io.to(channelRoom(campaignID, channel)), ++this.table(campaignID).seq[channel], channel);
        }
    }

    // Tells the Campaign Owner when the first Tabletop Display connects and when the last one is gone.
    private updateDisplayConnected(campaignID: string) {
        const table = this.table(campaignID);
        const connected = this.io.sockets.adapter.rooms.has(channelRoom(campaignID, 'display'));
        if (connected === table.displayConnected) return;
        table.displayConnected = connected;
        this.io.to(channelRoom(campaignID, 'owner')).emit('display-connected', { seq: ++table.seq.owner, connected });
    }
}
