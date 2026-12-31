import { createServer, Server as HttpServer } from 'http';
import { AddressInfo } from 'net';
import { Collection, ObjectId } from 'mongodb';
import { Server } from 'socket.io';
import { io as connectClient, Socket as ClientSocket } from 'socket.io-client';
import { setUpSockets } from '../src/sockets';
import { getCollection } from '../src/db/Mongo';
import logger from '../src/logger';
import MESSAGE_MODES from '../src/enum/MESSAGE_MODES';
import { insertUser, makeSocketToken, useTestDB, usersCollection } from './helpers';

useTestDB();

let httpServer: HttpServer;
let io: Server;
let url: string;
const clients: ClientSocket[] = [];

beforeAll(async () => {
    httpServer = createServer();
    io = new Server(httpServer);
    setUpSockets(io);
    await new Promise<void>(resolve => httpServer.listen(0, resolve));
    url = `http://localhost:${(httpServer.address() as AddressInfo).port}`;
});

afterEach(() => {
    clients.splice(0).forEach(client => client.disconnect());
});

afterAll(async () => {
    io.close();
    await new Promise(resolve => httpServer.close(resolve));
});

const ownerID = new ObjectId();
const playerID = new ObjectId();
const otherPlayerID = new ObjectId();
let campaignID: string;
let otherCampaignID: string;

beforeEach(async () => {
    const campaigns = (await getCollection('campaigns'))!;
    await campaigns.deleteMany({});
    const { insertedId } = await campaigns.insertOne({
        name: 'Barrowmaze', system: 'cairn', owner: ownerID,
        players: [{ playerID }, { playerID: otherPlayerID }], npcs: [], monsters: [],
    });
    campaignID = insertedId.toString();
    // the Player is in another Campaign too, which the Campaign Owner of the first one is not part of
    const other = await campaigns.insertOne({
        name: 'Hot Springs Island', system: 'cairn', owner: otherPlayerID,
        players: [{ playerID }], npcs: [], monsters: [],
    });
    otherCampaignID = other.insertedId.toString();
});

const usernames = new Map([[ownerID, 'owner'], [playerID, 'player'], [otherPlayerID, 'other-player']]);

// A connected socket of the User; each one is its own Session.
const connected = async (userID: ObjectId) => {
    const client = connectClient(url, {
        transports: ['websocket'], reconnection: false, forceNew: true,
        auth: { token: await makeSocketToken(userID, usernames.get(userID) ?? `user-${userID}`) },
    });
    clients.push(client);
    await new Promise<void>((resolve, reject) => {
        client.on('connect', resolve);
        client.on('connect_error', reject);
    });
    return client;
};

const joined = async (userID: ObjectId, roomID = campaignID) => {
    const client = await connected(userID);
    expect(await client.timeout(5000).emitWithAck('join-room', { roomID })).toEqual({ ok: true });
    return client;
};

// Everything a client is sent under one event name, as an array of each emit's arguments.
const received = (client: ClientSocket, event: string) => {
    const all: unknown[][] = [];
    client.on(event, (...args) => all.push(args));
    return all;
};

const next = (client: ClientSocket, event: string) => new Promise<any>(resolve => client.once(event, resolve));

// Long enough for an event the server would relay to have arrived.
const settle = () => new Promise(resolve => setTimeout(resolve, 150));

const message = (overrides: object = {}) => ({
    senderInfo: { _id: playerID.toString(), username: 'player', settings: { pfpID: 'cat', pfpColor: '000000' } },
    messageText: 'hello',
    gameID: campaignID,
    messageMode: MESSAGE_MODES.PUBLIC,
    ...overrides,
});

describe('chat-message', () => {
    it("reaches everyone in the Campaign's room, and nobody outside it", async () => {
        const owner = await joined(ownerID);
        const player = await joined(playerID);
        const elsewhere = await joined(otherPlayerID, otherCampaignID);
        const elsewhereGot = received(elsewhere, 'chat-message');
        const ownerGets = next(owner, 'chat-message');
        const playerGets = next(player, 'chat-message');

        player.emit('chat-message', message());

        expect(await ownerGets).toMatchObject({ messageText: 'hello', gameID: campaignID });
        expect(await playerGets).toMatchObject({ messageText: 'hello' });
        await settle();
        expect(elsewhereGot).toEqual([]);
    });

    it("is dropped when it names a Campaign whose room the sender has not joined", async () => {
        const owner = await joined(ownerID);
        const ownerGot = received(owner, 'chat-message');
        // a Player of the Campaign who has not joined its room, and a Player of another Campaign
        const notJoined = await connected(otherPlayerID);
        const elsewhere = await joined(playerID, otherCampaignID);

        notJoined.emit('chat-message', message({ senderInfo: { _id: otherPlayerID.toString(), username: 'other-player' } }));
        elsewhere.emit('chat-message', message());
        await settle();

        expect(ownerGot).toEqual([]);
    });

    it("names the sender from their token, whoever the message claims sent it", async () => {
        const owner = await joined(ownerID);
        const player = await joined(playerID);
        const ownerGets = next(owner, 'chat-message');

        player.emit('chat-message', message({ senderInfo: { _id: ownerID.toString(), username: 'owner', settings: { pfpID: 'cat', pfpColor: '000000' } } }));

        expect((await ownerGets).senderInfo).toMatchObject({ _id: playerID.toString(), username: 'player' });
    });

    describe("the sender's settings", () => {
        const claimed = { _id: playerID.toString(), username: 'player', settings: { pfpID: 'dragon', pfpColor: 'ff0000' } };

        const storeSettings = async (settings: unknown) =>
            (await usersCollection()).updateOne({ _id: playerID }, { $set: { settings } });

        beforeEach(async () => {
            await insertUser('player', { _id: playerID, settings: { pfpID: 'bear', pfpColor: '1a2b3c' } });
        });

        it("are the stored ones, whatever the message claims", async () => {
            const owner = await joined(ownerID);
            const player = await joined(playerID);
            const ownerGets = next(owner, 'chat-message');

            player.emit('chat-message', message({ senderInfo: claimed }));

            expect((await ownerGets).senderInfo.settings).toEqual({ pfpID: 'bear', pfpColor: '1a2b3c' });
        });

        it("show a change made while connected in later messages", async () => {
            const owner = await joined(ownerID);
            const player = await joined(playerID);
            const first = next(owner, 'chat-message');
            player.emit('chat-message', message());
            await first;

            await storeSettings({ pfpID: 'whale', pfpColor: 'ABCDEF' });
            const second = next(owner, 'chat-message');
            player.emit('chat-message', message());

            expect((await second).senderInfo.settings).toEqual({ pfpID: 'whale', pfpColor: 'ABCDEF' });
        });

        it.each<[string, unknown]>([
            ['CSS after the colour', 'ff0000; position: fixed; inset: 0'],
            ['a trailing newline', 'ff0000\n'],
            ['a leading #, which clients add themselves', '#ff0000'],
            ['too few digits', 'ff000'],
            ['no text at all', { $ne: null }],
        ])("have the fallback colour when the stored one is not a hex colour: %s", async (_, pfpColor) => {
            await storeSettings({ pfpID: 'bear', pfpColor });
            const owner = await joined(ownerID);
            const player = await joined(playerID);
            const ownerGets = next(owner, 'chat-message');

            player.emit('chat-message', message({ senderInfo: claimed }));

            expect((await ownerGets).senderInfo.settings).toEqual({ pfpID: 'bear', pfpColor: '808080' });
        });

        it("are the default picture and the fallback colour when none are stored", async () => {
            await (await usersCollection()).updateOne({ _id: playerID }, { $unset: { settings: '' } });
            const owner = await joined(ownerID);
            const player = await joined(playerID);
            const ownerGets = next(owner, 'chat-message');

            player.emit('chat-message', message({ senderInfo: claimed }));

            expect((await ownerGets).senderInfo.settings).toEqual({ pfpID: 'default', pfpColor: '808080' });
        });
    });

    it("whispers to every socket of the Campaign Owner in the room and the sender, and nobody else", async () => {
        const ownerLaptop = await joined(ownerID);
        const ownerPhone = await joined(ownerID);
        const ownerElsewhere = await connected(ownerID);
        const player = await joined(playerID);
        const otherPlayer = await joined(otherPlayerID);
        const ownerElsewhereGot = received(ownerElsewhere, 'chat-message');
        const otherPlayerGot = received(otherPlayer, 'chat-message');
        const arrivals = [ownerLaptop, ownerPhone, player].map(client => next(client, 'chat-message'));

        player.emit('chat-message', message({ messageMode: MESSAGE_MODES.GM, messageText: 'psst' }));

        for (const arrival of arrivals) {
            expect(await arrival).toMatchObject({ messageText: 'psst' });
        }
        await settle();
        expect(otherPlayerGot).toEqual([]);
        expect(ownerElsewhereGot).toEqual([]);
    });

    it("whispers only to the sender while the Campaign Owner is not in the room", async () => {
        const player = await joined(playerID);
        const otherPlayer = await joined(otherPlayerID);
        const ownerNotJoined = await connected(ownerID);
        const othersGot = [otherPlayer, ownerNotJoined].map(client => received(client, 'chat-message'));
        const playerGets = next(player, 'chat-message');

        player.emit('chat-message', message({ messageMode: MESSAGE_MODES.GM, messageText: 'psst' }));

        expect(await playerGets).toMatchObject({ messageText: 'psst' });
        await settle();
        expect(othersGot).toEqual([[], []]);
    });

    it("sends a secret message only to the sender", async () => {
        const owner = await joined(ownerID);
        const player = await joined(playerID);
        const ownerGot = received(owner, 'chat-message');
        const playerGets = next(player, 'chat-message');

        player.emit('chat-message', message({ messageMode: MESSAGE_MODES.SECRET, messageText: '/r d20' }));

        expect(await playerGets).toMatchObject({ messageText: '/r d20', rollResult: expect.anything() });
        await settle();
        expect(ownerGot).toEqual([]);
    });
});

describe('chat-messages sent in a burst', () => {
    afterEach(() => jest.restoreAllMocks());

    // Holds up the first lookup of a User's settings, which every message needs, until the promise settles.
    const holdUpFirstSettingsLookup = (userID: ObjectId, until: Promise<unknown>) => {
        const findOne = Collection.prototype.findOne;
        let heldUp = false;
        jest.spyOn(Collection.prototype, 'findOne').mockImplementation(async function (this: Collection, ...args: any[]) {
            if (!heldUp && this.collectionName === 'users' && userID.equals(args[0]?._id)) {
                heldUp = true;
                await until;
            }
            return (<any> findOne).apply(this, args);
        });
    };

    const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

    const texts = (got: unknown[][]) => got.map(([data]) => (<{ messageText: string }> data).messageText);

    it("arrive in the order they were sent, whatever each one has to look up", async () => {
        const owner = await joined(ownerID);
        const player = await joined(playerID);
        const ownerGot = received(owner, 'chat-message');
        holdUpFirstSettingsLookup(playerID, wait(100));

        player.emit('chat-message', message({ messageText: 'one' }));
        player.emit('chat-message', message({ messageText: 'two', messageMode: MESSAGE_MODES.GM }));
        player.emit('chat-message', message({ messageText: 'three' }));
        await wait(400);

        expect(texts(ownerGot)).toEqual(['one', 'two', 'three']);
    });

    it("still arrive when one before them fails", async () => {
        const owner = await joined(ownerID);
        const player = await joined(playerID);
        const ownerGot = received(owner, 'chat-message');
        const logged = jest.spyOn(logger, 'error');
        // only a whisper reads the Campaign
        const findOne = Collection.prototype.findOne;
        jest.spyOn(Collection.prototype, 'findOne').mockImplementation(async function (this: Collection, ...args: any[]) {
            if (this.collectionName === 'campaigns') throw new Error('database unavailable');
            return (<any> findOne).apply(this, args);
        });

        player.emit('chat-message', message({ messageText: 'lost', messageMode: MESSAGE_MODES.GM }));
        player.emit('chat-message', message({ messageText: 'two' }));
        player.emit('chat-message', message({ messageText: 'three' }));
        await wait(300);

        expect(texts(ownerGot)).toEqual(['two', 'three']);
        expect(logged).toHaveBeenCalledWith(expect.objectContaining({ userID: playerID }), expect.stringContaining('chat message'));
    });

    it("all arrive when the sender disconnects while the server is still working on them", async () => {
        const owner = await joined(ownerID);
        const player = await joined(playerID);
        const ownerGot = received(owner, 'chat-message');
        let letGo = () => {};
        holdUpFirstSettingsLookup(playerID, new Promise<void>(resolve => letGo = resolve));

        player.emit('chat-message', message({ messageText: 'one' }));
        player.emit('chat-message', message({ messageText: 'two' }));
        // the server has both by now, but has sent neither on
        await settle();
        player.disconnect();
        await settle();
        letGo();
        await settle();

        expect(texts(ownerGot)).toEqual(['one', 'two']);
    });

    it("do not hold up another User's messages", async () => {
        const owner = await joined(ownerID);
        const player = await joined(playerID);
        const ownerGot = received(owner, 'chat-message');
        let letGo = () => {};
        holdUpFirstSettingsLookup(playerID, new Promise<void>(resolve => letGo = resolve));

        player.emit('chat-message', message({ messageText: 'held up' }));
        await settle();
        owner.emit('chat-message', message({ messageText: 'not held up' }));
        await settle();
        expect(texts(ownerGot)).toEqual(['not held up']);

        letGo();
        await settle();
        expect(texts(ownerGot)).toEqual(['not held up', 'held up']);
    });
});

describe('chat-message contents', () => {
    it("drops a roll result the sender made up for a message that rolls nothing", async () => {
        const owner = await joined(ownerID);
        const player = await joined(playerID);
        const ownerGets = next(owner, 'chat-message');

        player.emit('chat-message', message({ messageText: 'nat 20!', rollResult: { notation: 'd20', total: 20, splitRolls: [] } }));

        expect(await ownerGets).not.toHaveProperty('rollResult');
    });

    it("rolls the dice itself, whatever roll result the sender claims", async () => {
        const owner = await joined(ownerID);
        const player = await joined(playerID);
        const ownerGets = next(owner, 'chat-message');

        player.emit('chat-message', message({ messageText: '/r 1d1', rollResult: { notation: '1d1', total: 20, splitRolls: [] } }));

        expect((await ownerGets).rollResult).toMatchObject({ notation: '1d1', total: 1 });
    });

    it("drops language data the sender made up for a message that is not in a language", async () => {
        const owner = await joined(ownerID);
        const player = await joined(playerID);
        const ownerGets = next(owner, 'chat-message');

        player.emit('chat-message', message({ messageText: 'Mellon', langData: { name: 'elvish', originalMessage: 'I am the king' } }));

        expect(await ownerGets).not.toHaveProperty('langData');
    });

    describe("the character a skill check names", () => {
        let playersCharacterID: ObjectId;

        beforeEach(async () => {
            const characters = (await getCollection('characters'))!;
            await characters.deleteMany({});
            playersCharacterID = (await characters.insertOne({ name: 'Bramble Underhill', playerID })).insertedId;
            const otherCharacterID = (await characters.insertOne({ name: 'Wick', playerID: otherPlayerID })).insertedId;
            await (await getCollection('campaigns'))!.updateOne({ _id: new ObjectId(campaignID) }, { $set: {
                players: [{ playerID, characterID: playersCharacterID }, { playerID: otherPlayerID, characterID: otherCharacterID }],
            } });
        });

        const skillCheck = (characterName: string) => message({
            messageText: '/r d20+2',
            skillCheckInfo: { characterName, skillName: 'stealth', entityID: '', flag: '', diceAccent: 'roll-over', target: 0 },
        });

        it.each([
            ["their own character's name", 'Bramble Underhill'],
            ["their own character's first name", 'Bramble'],
        ])("is kept when a Player sends %s", async (_, characterName) => {
            const owner = await joined(ownerID);
            const player = await joined(playerID);
            const ownerGets = next(owner, 'chat-message');

            player.emit('chat-message', skillCheck(characterName));

            expect((await ownerGets).skillCheckInfo).toMatchObject({ characterName, skillName: 'stealth' });
        });

        it.each([
            ["another Player's character", 'Wick'],
            ['a character that is not theirs', 'Strahd'],
        ])("is left out when a Player names %s", async (_, characterName) => {
            const owner = await joined(ownerID);
            const player = await joined(playerID);
            const ownerGets = next(owner, 'chat-message');

            player.emit('chat-message', skillCheck(characterName));

            expect((await ownerGets).skillCheckInfo).toMatchObject({ characterName: '', skillName: 'stealth' });
        });

        it("is kept whatever it is when the Campaign Owner sends it, for their NPCs and monsters", async () => {
            const owner = await joined(ownerID);
            const player = await joined(playerID);
            const playerGets = next(player, 'chat-message');

            owner.emit('chat-message', skillCheck('Strahd'));

            expect((await playerGets).skillCheckInfo).toMatchObject({ characterName: 'Strahd' });
        });
    });
});

describe('change-character', () => {
    const character = { _id: new ObjectId().toString(), name: 'Bramble', playerID: playerID.toString() };

    it("reaches every socket of the Player it addresses in the room, and nobody else", async () => {
        const owner = await joined(ownerID);
        const playerLaptop = await joined(playerID);
        const playerPhone = await joined(playerID);
        const playerElsewhere = await joined(playerID, otherCampaignID);
        const otherPlayer = await joined(otherPlayerID);
        const othersGot = [owner, playerElsewhere, otherPlayer].map(client => received(client, 'change-character'));
        const arrivals = [playerLaptop, playerPhone].map(client => next(client, 'change-character'));

        owner.emit('change-character', { roomID: campaignID, to: { playerID: playerID.toString() }, character });

        for (const arrival of arrivals) {
            expect(await arrival).toEqual(character);
        }
        await settle();
        expect(othersGot).toEqual([[], [], []]);
    });

    it("reaches the Campaign Owner's sockets in the room when addressed to the Owner, but not the sending socket", async () => {
        const owner = await joined(ownerID);
        const player = await joined(playerID);
        const otherPlayer = await joined(otherPlayerID);
        const othersGot = [player, otherPlayer].map(client => received(client, 'change-character'));
        const ownerGets = next(owner, 'change-character');

        player.emit('change-character', { roomID: campaignID, to: 'owner', character });

        expect(await ownerGets).toEqual(character);
        await settle();
        expect(othersGot).toEqual([[], []]);
    });

    it("is dropped when a Player addresses another Player: Players address only the Campaign Owner", async () => {
        const owner = await joined(ownerID);
        const player = await joined(playerID);
        const otherPlayer = await joined(otherPlayerID);
        const othersGot = [owner, otherPlayer].map(client => received(client, 'change-character'));

        player.emit('change-character', { roomID: campaignID, to: { playerID: otherPlayerID.toString() }, character });
        await settle();

        expect(othersGot).toEqual([[], []]);
    });

    it.each<[string, (owner: ClientSocket) => object]>([
        ["names a Campaign whose room the sender has not joined", () => ({ roomID: otherCampaignID, to: 'owner', character })],
        ["names no Campaign", () => ({ to: 'owner', character })],
        ["addresses nobody it knows", () => ({ roomID: campaignID, to: { playerID: { $ne: null } }, character })],
        ["addresses a socket id instead of a person", owner => ({ roomID: campaignID, receiverSocketID: owner.id, character })],
    ])('is dropped when it %s', async (_, data) => {
        const owner = await joined(ownerID);
        const player = await joined(playerID);
        const ownerGot = received(owner, 'change-character');

        player.emit('change-character', data(owner));
        await settle();

        expect(ownerGot).toEqual([]);
    });
});

describe('add-character', () => {
    const character = { _id: new ObjectId().toString(), name: 'Bramble', playerID: playerID.toString() };

    it("reaches the Campaign Owner's sockets in the room", async () => {
        const owner = await joined(ownerID);
        const player = await joined(playerID);
        const otherPlayer = await joined(otherPlayerID);
        const othersGot = [player, otherPlayer].map(client => received(client, 'add-character'));
        const ownerGets = next(owner, 'add-character');

        player.emit('add-character', { roomID: campaignID, character });

        expect(await ownerGets).toEqual(character);
        await settle();
        expect(othersGot).toEqual([[], []]);
    });

    it("is dropped when it names a Campaign whose room the sender has not joined", async () => {
        const owner = await joined(ownerID);
        const player = await joined(playerID, otherCampaignID);
        const ownerGot = received(owner, 'add-character');

        player.emit('add-character', { roomID: campaignID, character, ownerSocketID: owner.id });
        await settle();

        expect(ownerGot).toEqual([]);
    });
});

describe('delete-character', () => {
    const characterID = new ObjectId().toString();

    it("reaches the Campaign Owner, the Player it names and the sender, in the room", async () => {
        const owner = await joined(ownerID);
        const player = await joined(playerID);
        const otherPlayer = await joined(otherPlayerID);
        const otherPlayerGot = received(otherPlayer, 'delete-character');
        const arrivals = [owner, player].map(client => new Promise(resolve => client.once('delete-character', (...args) => resolve(args))));

        owner.emit('delete-character', { roomID: campaignID, playerID: playerID.toString(), characterID, isNPC: false });

        for (const arrival of arrivals) {
            expect(await arrival).toEqual([characterID, false]);
        }
        await settle();
        expect(otherPlayerGot).toEqual([]);
    });

    it("reaches only the Campaign Owner and the sender when a Player names another Player", async () => {
        const owner = await joined(ownerID);
        const player = await joined(playerID);
        const otherPlayer = await joined(otherPlayerID);
        const otherPlayerGot = received(otherPlayer, 'delete-character');
        const arrivals = [owner, player].map(client => new Promise(resolve => client.once('delete-character', (...args) => resolve(args))));

        player.emit('delete-character', { roomID: campaignID, playerID: otherPlayerID.toString(), characterID, isNPC: false });

        for (const arrival of arrivals) {
            expect(await arrival).toEqual([characterID, false]);
        }
        await settle();
        expect(otherPlayerGot).toEqual([]);
    });

    it("reaches the Campaign Owner for an NPC, which names no Player", async () => {
        const owner = await joined(ownerID);
        const player = await joined(playerID);
        const playerGot = received(player, 'delete-character');
        const ownerGets = new Promise(resolve => owner.once('delete-character', (...args) => resolve(args)));

        owner.emit('delete-character', { roomID: campaignID, characterID, isNPC: true });

        expect(await ownerGets).toEqual([characterID, true]);
        await settle();
        expect(playerGot).toEqual([]);
    });

    it("is dropped when it names a Campaign whose room the sender has not joined", async () => {
        const owner = await joined(ownerID);
        const stranger = await connected(otherPlayerID);
        const ownerGot = received(owner, 'delete-character');

        stranger.emit('delete-character', { roomID: campaignID, characterID, isNPC: false, ownerSocketID: owner.id });
        await settle();

        expect(ownerGot).toEqual([]);
    });
});

describe('a character event', () => {
    afterEach(() => jest.restoreAllMocks());

    const character = { _id: new ObjectId().toString(), name: 'Bramble', playerID: playerID.toString() };

    it.each<[string, () => object]>([
        ['change-character', () => ({ roomID: campaignID, to: 'owner', character })],
        ['add-character', () => ({ roomID: campaignID, character })],
        ['delete-character', () => ({ roomID: campaignID, characterID: character._id, isNPC: false })],
    ])("is logged and dropped when the Campaign can't be read, and the socket's next one still arrives: %s", async (event, data) => {
        const owner = await joined(ownerID);
        const player = await joined(playerID);
        const ownerGot = received(owner, event);
        const logged = jest.spyOn(logger, 'error');
        // the socket has joined, so the next read is the event's
        jest.spyOn(Collection.prototype, 'findOne').mockRejectedValueOnce(<never> new Error('database unavailable'));

        player.emit(event, data());
        await settle();

        expect(ownerGot).toEqual([]);
        expect(logged).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(Error), userID: playerID }), expect.stringContaining(event));

        player.emit(event, data());
        await settle();
        expect(ownerGot).toHaveLength(1);
    });
});

describe('socket ids', () => {
    it("are never used to address anyone: ack-join and ack-owner-join are not relayed, and joins are not announced", async () => {
        const player = await joined(playerID);
        const playerGot = ['ack-join', 'ack-owner-join', 'user-joined-room'].map(event => received(player, event));
        const owner = await joined(ownerID);

        owner.emit('ack-join', { ownerSocketID: owner.id, joinedUserSocketID: player.id });
        owner.emit('ack-owner-join', { ownerSocketID: player.id, userID: ownerID.toString(), socketID: owner.id });
        await settle();

        expect(playerGot).toEqual([[], [], []]);
    });
});
