import SocketIO, { CodexSocket, dataOf, SocketUser } from "../../interfaces/SocketIO";
import { getCollection } from "../../db/Mongo";
import { Collection, Document, ObjectId } from "mongodb";
import Campaign from "../../interfaces/Campaign";
import { DateTime } from "luxon";
import MessageData from "../../interfaces/MessageData";
import JoinRoomEmit, { JoinRoomAck } from "../../interfaces/emits/JoinRoomEmit";
import { socketsInCampaignRoom } from "../../sockets";
import ChangeCharacterEmit, { Addressee } from "../../interfaces/emits/ChangeCharacterEmit";
import AddCharacterEmit from "../../interfaces/emits/AddCharacterEmit";
import DeleteCharacterEmit from "../../interfaces/emits/DeleteCharacterEmit";
import DiceHandler from "../../services/DiceHandler";
import LangModule from "../../services/LangModule";
import MESSAGE_MODES from "../../enum/MESSAGE_MODES";
import logger from "../../logger";
import { CHAT_HELP } from "../../enum/CHAT_HELP";
import { safeUserSettings } from "../../util/userSettings";

// The Campaign Owner and the Players of one Campaign, by User id.
type CampaignPeople = { campaignID: string, ownerID: string, playerIDs: string[] };

export default class SocketsController {
    private io: SocketIO;
    private diceHandler: DiceHandler;
    private langModule: LangModule;
    // Per socket, settles once every chat message it has sent so far is dealt with. Weak, so it goes when the socket does.
    private chatQueues = new WeakMap<CodexSocket, Promise<void>>();

    constructor(io: SocketIO) {
        this.io = io;
        this.diceHandler = new DiceHandler();
        this.langModule = new LangModule();
    }

    // The Campaign with this id; null if there is no such Campaign.
    private async getCampaign(campaignID: unknown) {
        if (typeof campaignID !== 'string' || !ObjectId.isValid(campaignID)) {
            return null;
        }
        const campaignsCollection = <Collection<Document>> await getCollection('campaigns');
        return <Campaign | null> await campaignsCollection.findOne({ _id: new ObjectId(campaignID) });
    }

    // The Campaign Owner and the Players of the Campaign, by User id; null if there is no such Campaign.
    private async getCampaignPeople(campaignID: unknown): Promise<CampaignPeople | null> {
        const campaign = await this.getCampaign(campaignID);
        if (typeof campaignID !== 'string' || !campaign) {
            return null;
        }

        return { campaignID, ownerID: campaign.owner.toString(), playerIDs: campaign.players.map(player => player.playerID.toString()) };
    }

    // The ids of the sockets these Users have in the Campaign's room.
    private async socketIDsInRoom(roomID: string, userIDs: string[]) {
        return (await socketsInCampaignRoom(this.io, roomID, userIDs)).map(socket => socket.id);
    }

    // The Campaign room the event names, if the sending socket has joined it; events naming any other are dropped.
    private joinedRoom(socket: CodexSocket, roomID: unknown, event: string) {
        if (typeof roomID === 'string' && socket.rooms.has(roomID)) {
            return roomID;
        }
        logger.info({ userID: dataOf(socket).user._id, roomID, event }, `dropped '${event}': the socket has not joined that campaign's room`);
        return null;
    }

    // The User id of whoever the sender addresses in this Campaign; null if there is no such addressee.
    // Anyone may address the Campaign Owner; only the Campaign Owner may address a Player.
    private addresseeID(people: CampaignPeople, senderID: string, to: Addressee | undefined) {
        if (to === 'owner') {
            return people.ownerID;
        }
        const playerID = to?.playerID;
        return senderID === people.ownerID && typeof playerID === 'string' && people.playerIDs.includes(playerID) ? playerID : null;
    }

    // Sends to these sockets, unless there are none: socket.io would send an emit addressed to no room to everyone.
    private emitTo(socketIDs: string[], event: string, ...args: unknown[]) {
        if (socketIDs.length > 0) {
            this.io.to(socketIDs).emit(event, ...args);
        }
    }

    // Runs a character event's handler; if it fails, such as on a database read, the event is logged and dropped.
    // Never rejects: nothing catches an event's rejection, and an unhandled one stops Codex.
    private async logAndDropOnFailure(socket: CodexSocket, event: string, roomID: unknown, run: () => Promise<void>) {
        try {
            await run();
        }
        catch (error) {
            const userID = dataOf(socket).user._id;
            logger.error({ error, userID, roomID, event }, `dropped '${event}' of user '${userID}': it failed`);
        }
    }

    // Sends a character to the sockets the addressee has in the room, other than the sending one.
    private async relayCharacter(socket: CodexSocket, event: string, data: { roomID?: unknown, to?: Addressee, character?: unknown } | undefined) {
        const roomID = this.joinedRoom(socket, data?.roomID, event);
        const people = roomID && await this.getCampaignPeople(roomID);
        const userID = people && this.addresseeID(people, dataOf(socket).user._id.toString(), data?.to);
        if (!roomID || !userID) {
            return;
        }
        const receivers = await this.socketIDsInRoom(roomID, [userID]);
        this.emitTo(receivers.filter(id => id !== socket.id), event, data?.character);
    }

    public async changeCharacter(socket: CodexSocket, data: Partial<ChangeCharacterEmit> | undefined) {
        await this.logAndDropOnFailure(socket, 'change-character', data?.roomID, () => this.relayCharacter(socket, 'change-character', data));
    }

    public async addCharacter(socket: CodexSocket, data: Partial<AddCharacterEmit> | undefined) {
        await this.logAndDropOnFailure(socket, 'add-character', data?.roomID, () => this.relayCharacter(socket, 'add-character', { ...data, to: 'owner' }));
    }

    public async deleteCharacter(socket: CodexSocket, data: Partial<DeleteCharacterEmit> | undefined) {
        await this.logAndDropOnFailure(socket, 'delete-character', data?.roomID, () => this.relayDeletion(socket, data));
    }

    // Tells the Campaign Owner, the sender and the Player it names, if the sender may address them, of a deleted character.
    private async relayDeletion(socket: CodexSocket, data: Partial<DeleteCharacterEmit> | undefined) {
        const roomID = this.joinedRoom(socket, data?.roomID, 'delete-character');
        const people = roomID && await this.getCampaignPeople(roomID);
        if (!roomID || !people) {
            return;
        }
        const senderID = dataOf(socket).user._id.toString();
        // a Player's own deletions reach them as the sender; only the Campaign Owner's reach another Player
        const playerID = typeof data?.playerID === 'string' ? this.addresseeID(people, senderID, { playerID: data.playerID }) : null;
        const receivers = await this.socketIDsInRoom(roomID, [...new Set([people.ownerID, senderID, ...(playerID ? [playerID] : [])])]);
        this.emitTo(receivers, 'delete-character', data?.characterID, data?.isNPC);
    }

    // The character name a skill check may carry: any for the Campaign Owner, whose NPCs and monsters these are;
    // for a Player only their own character's name (or its first word, as Cairn sheets send it), and otherwise none.
    private async characterNameFor(sender: SocketUser, roomID: string, characterName: unknown) {
        if (typeof characterName !== 'string' || characterName === '') {
            return '';
        }
        const campaign = await this.getCampaign(roomID);
        const senderID = sender._id.toString();
        if (!campaign) {
            return '';
        }
        if (campaign.owner.toString() === senderID) {
            return characterName;
        }
        const characterID = campaign.players.find(player => player.playerID.toString() === senderID)?.characterID;
        const character = characterID && await (<Collection<Document>> await getCollection('characters')).findOne({ _id: characterID });
        const name = typeof character?.name === 'string' ? character.name : null;
        return name !== null && (characterName === name || characterName === name.split(' ')[0]) ? characterName : '';
    }

    // The sender's settings as stored now, so that a change made while connected shows in their next message.
    // A failed lookup costs them their look, not the message.
    private async settingsOf(sender: SocketUser) {
        try {
            const usersCollection = <Collection<Document>> await getCollection('users');
            const user = await usersCollection.findOne({ _id: sender._id }, { projection: { settings: 1 } });
            return safeUserSettings(user?.settings);
        }
        catch (error) {
            logger.error({ error, userID: sender._id }, `could not look up the settings of user '${sender._id}' for a chat message`);
            return safeUserSettings(null);
        }
    }

    // Answers 'join-room'. A failed read is answered 'failed', never thrown: an unhandled rejection stops Codex.
    public async joinRoom(socket: CodexSocket, data: Partial<JoinRoomEmit> | undefined, ack: (answer: JoinRoomAck) => void) {
        try {
            await this.checkAndJoin(socket, data, ack);
        }
        catch (error) {
            const userID = dataOf(socket).user._id.toString();
            logger.error({ error, userID, roomID: data?.roomID }, `could not let user '${userID}' join a socket room`);
            // nobody stays in the room unchecked; only a Campaign's room, never one of the socket's own, such as its User's
            if (typeof data?.roomID === 'string' && ObjectId.isValid(data.roomID)) socket.leave(data.roomID);
            ack({ ok: false, code: 'failed' });
        }
    }

    // Puts the socket in the Campaign's room if its User is the Campaign Owner or a Player; events are addressed to people in that room.
    private async checkAndJoin(socket: CodexSocket, data: Partial<JoinRoomEmit> | undefined, ack: (answer: JoinRoomAck) => void) {
        const userID = dataOf(socket).user._id.toString();
        const refuse = () => {
            logger.info({ userID, roomID: data?.roomID }, `user '${userID}' refused socket room: not in the campaign`);
            ack({ ok: false, code: 'not_in_campaign' });
        };
        const isIn = (people: CampaignPeople | null) =>
            !!people && (people.ownerID === userID || people.playerIDs.includes(userID));

        // checked only here: later events trust that a socket in the room belongs to the Campaign Owner or a Player
        const people = await this.getCampaignPeople(data?.roomID);
        if (!people || !isIn(people)) {
            return refuse();
        }
        const roomID = people.campaignID;
        socket.join(roomID);

        // A kick or a deletion announced while the Campaign was read took out of the room whoever was in it then,
        // which was not yet this socket; read it again now the socket is in, so that one can't slip through.
        if (!isIn(await this.getCampaignPeople(roomID))) {
            socket.leave(roomID);
            return refuse();
        }

        logger.info({ userID, roomID }, `user '${userID}' joined socket room '${roomID}' successfully`);
        ack({ ok: true });
    }

    // Sends the message on once the socket's earlier ones are: each needs lookups, and must not overtake another meanwhile.
    public handleMessage(senderSocket: CodexSocket, data: Partial<MessageData> | undefined) {
        // checked now, not in its turn: a socket that has disconnected by then is in no room
        const roomID = this.joinedRoom(senderSocket, data?.gameID, 'chat-message');
        if (!roomID || typeof data?.messageText !== 'string') {
            return;
        }
        const messageData = <MessageData> data;
        const earlier = this.chatQueues.get(senderSocket) ?? Promise.resolve();
        this.chatQueues.set(senderSocket, earlier.then(() => this.sendMessage(senderSocket, roomID, messageData)).catch(error => {
            const userID = dataOf(senderSocket).user._id;
            logger.error({ error, userID, roomID }, `could not send a chat message of user '${userID}'`);
        }));
    }

    /**
     * Checks if message starts with roll command; if it does, rolls the dice; adds timestamp to the message and sends it
     */
    private async sendMessage(senderSocket: CodexSocket, roomID: string, messageData: MessageData) {
        // the sender is whoever the token names, with the settings (how they look in the chat) stored for them
        const sender = dataOf(senderSocket).user;
        messageData.senderInfo = { _id: sender._id.toString(), username: sender.username, settings: await this.settingsOf(sender) };
        // roll results and language data are the server's to work out from the text, below
        delete messageData.rollResult;
        delete messageData.langData;
        if (messageData.skillCheckInfo) {
            messageData.skillCheckInfo = { ...messageData.skillCheckInfo, characterName: await this.characterNameFor(sender, roomID, messageData.skillCheckInfo.characterName) };
        }

        // handle rolling with regex - might want to refactor into some kind of command handler if more commands are needed
        if (/^\/roll\040|^\/r\040/.test(messageData.messageText)) {
            Object.assign(messageData, { rollResult: this.diceHandler.rollDice(messageData.messageText)});
        }

        // fantasy "language" module, replaces the text with gibberish
        if (/^\/lang\040|^\/l\040/.test(messageData.messageText)) {
            Object.assign(messageData, {...this.langModule.composeMessage(messageData.messageText)});
        }

        // sends the help message
        if (/^\/help$|^\/h$/.test(messageData.messageText)) {
            Object.assign(messageData, { messageMode: MESSAGE_MODES.SECRET, messageText: CHAT_HELP });
        }

        // format looks like e.g. 'Mar 14, 18:41'
        const timestamp = DateTime.now().toLocaleString({
            month: 'short', 
            day: '2-digit', 
            hour: '2-digit', 
            minute: '2-digit', 
            hourCycle: 'h23'
        });

        Object.assign(messageData, { timestamp: timestamp });

        // sends the message to either the whole room, only back to the sender or as a whisper to the Campaign Owner
        const senderID = sender._id.toString();
        const mode = messageData.messageMode ?? MESSAGE_MODES.PUBLIC;
        if (mode === MESSAGE_MODES.PUBLIC) {
            this.io.to(roomID).emit('chat-message', messageData);
            return;
        }
        const ownerID = mode === MESSAGE_MODES.GM ? (await this.getCampaignPeople(roomID))?.ownerID : undefined;
        const receivers = await this.socketIDsInRoom(roomID, [senderID, ...(ownerID ? [ownerID] : [])]);
        this.emitTo(receivers, 'chat-message', messageData);
    }
    
}