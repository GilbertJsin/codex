import { Socket } from "socket.io";
import SocketIO from "../../interfaces/SocketIO";
import { getCollection } from "../../db/Mongo";
import { Collection, Document, ObjectId, WithId } from "mongodb";
import Campaign from "../../interfaces/Campaign";
import { DateTime } from "luxon";
import MessageData from "../../interfaces/MessageData";
import JoinRoomEmit, { JoinRoomAck } from "../../interfaces/emits/JoinRoomEmit";
import { SocketUser, userRoom } from "../../sockets";
import ChangeCharacterEmit, { Addressee } from "../../interfaces/emits/ChangeCharacterEmit";
import AddCharacterEmit from "../../interfaces/emits/AddCharacterEmit";
import DeleteCharacterEmit from "../../interfaces/emits/DeleteCharacterEmit";
import DiceHandler from "../../services/DiceHandler";
import LangModule from "../../services/LangModule";
import MESSAGE_MODES from "../../enum/MESSAGE_MODES";
import logger from "../../logger";
import { CHAT_HELP } from "../../enum/CHAT_HELP";


export default class SocketsController {
    private io: SocketIO;
    private diceHandler: DiceHandler;
    private langModule: LangModule;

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

    // The Campaign's Owner and Players, by User id; null if there is no such Campaign.
    private async getMembers(campaignID: unknown) {
        const campaign = await this.getCampaign(campaignID);
        if (typeof campaignID !== 'string' || !campaign) {
            return null;
        }

        return { campaignID, ownerID: campaign.owner.toString(), playerIDs: campaign.players.map(player => player.playerID.toString()) };
    }

    // The sockets of these Users that are in the Campaign's room: every Session each of them has open there.
    private async socketsInRoom(roomID: string, userIDs: string[]) {
        if (userIDs.length === 0) {
            return [];
        }
        const sockets = await this.io.in(userIDs.map(userRoom)).fetchSockets();
        return sockets.filter(socket => socket.rooms.has(roomID)).map(socket => socket.id);
    }

    // The Campaign room the event names, if the sending socket has joined it; events naming any other are dropped.
    private joinedRoom(socket: Socket, roomID: unknown, event: string) {
        if (typeof roomID === 'string' && socket.rooms.has(roomID)) {
            return roomID;
        }
        logger.info({ userID: (<SocketUser> socket.data.user)._id, roomID, event }, `dropped '${event}': the socket has not joined that campaign's room`);
        return null;
    }

    // The User id of whoever the sender addresses in this Campaign; null if there is no such Campaign or addressee.
    // Anyone may address the Campaign Owner; only the Campaign Owner may address a Player.
    private async userIDOf(roomID: string, senderID: string, to: Addressee | undefined) {
        const members = await this.getMembers(roomID);
        if (!members) {
            return null;
        }
        if (to === 'owner') {
            return members.ownerID;
        }
        const playerID = to?.playerID;
        return senderID === members.ownerID && typeof playerID === 'string' && members.playerIDs.includes(playerID) ? playerID : null;
    }

    // Sends to these sockets, unless there are none: socket.io would send an emit addressed to no room to everyone.
    private emitTo(socketIDs: string[], event: string, ...args: unknown[]) {
        if (socketIDs.length > 0) {
            this.io.to(socketIDs).emit(event, ...args);
        }
    }

    public async changeCharacter(socket: Socket, data: Partial<ChangeCharacterEmit> | undefined) {
        const roomID = this.joinedRoom(socket, data?.roomID, 'change-character');
        const userID = roomID && await this.userIDOf(roomID, (<SocketUser> socket.data.user)._id.toString(), data?.to);
        if (!roomID || !userID) {
            return;
        }
        const receivers = await this.socketsInRoom(roomID, [userID]);
        this.emitTo(receivers.filter(id => id !== socket.id), 'change-character', data?.character);
    }

    public async addCharacter(socket: Socket, data: Partial<AddCharacterEmit> | undefined) {
        const roomID = this.joinedRoom(socket, data?.roomID, 'add-character');
        const ownerID = roomID && await this.userIDOf(roomID, (<SocketUser> socket.data.user)._id.toString(), 'owner');
        if (!roomID || !ownerID) {
            return;
        }
        const receivers = await this.socketsInRoom(roomID, [ownerID]);
        this.emitTo(receivers.filter(id => id !== socket.id), 'add-character', data?.character);
    }

    public async deleteCharacter(socket: Socket, data: Partial<DeleteCharacterEmit> | undefined) {
        const roomID = this.joinedRoom(socket, data?.roomID, 'delete-character');
        const senderID = (<SocketUser> socket.data.user)._id.toString();
        const ownerID = roomID && await this.userIDOf(roomID, senderID, 'owner');
        if (!roomID || !ownerID) {
            return;
        }
        // a Player's own deletions reach them as the sender; only the Campaign Owner's reach another Player
        const playerID = typeof data?.playerID === 'string' && await this.userIDOf(roomID, senderID, { playerID: data.playerID });
        const playerIDs = playerID ? [playerID] : [];
        const receivers = await this.socketsInRoom(roomID, [...new Set([ownerID, senderID, ...playerIDs])]);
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

    // Puts the socket in the Campaign's room if its User is the Campaign Owner or a Player; events are addressed to people in that room.
    public async joinRoom(socket: Socket, data: Partial<JoinRoomEmit> | undefined, ack: (answer: JoinRoomAck) => void) {
        const userID = (<SocketUser> socket.data.user)._id.toString();
        const refuse = () => {
            logger.info({ userID, roomID: data?.roomID }, `user '${userID}' refused socket room: not in the campaign`);
            ack({ ok: false, code: 'not_in_campaign' });
        };
        const isIn = (members: Awaited<ReturnType<SocketsController['getMembers']>>) =>
            !!members && (members.ownerID === userID || members.playerIDs.includes(userID));

        // checked only here: later events trust the socket's membership of the room
        const members = await this.getMembers(data?.roomID);
        if (!members || !isIn(members)) {
            return refuse();
        }
        const roomID = members.campaignID;
        socket.join(roomID);

        // A kick or a deletion announced while the Campaign was read took out of the room whoever was in it then,
        // which was not yet this socket; read it again now the socket is in, so that one can't slip through.
        if (!isIn(await this.getMembers(roomID))) {
            socket.leave(roomID);
            return refuse();
        }

        logger.info({ userID, roomID }, `user '${userID}' joined socket room '${roomID}' successfully`);
        ack({ ok: true });
    }

    /**
     * Checks if message starts with roll command; if it does, rolls the dice; adds timestamp to the message and sends it
     */
    public async handleMessage(senderSocket: Socket, messageData: MessageData) {
        const roomID = this.joinedRoom(senderSocket, messageData?.gameID, 'chat-message');
        if (!roomID) {
            return;
        }
        // the sender is whoever the token names; only their settings (how they look in the chat) come from the client
        const sender = <SocketUser> senderSocket.data.user;
        messageData.senderInfo = { ...messageData.senderInfo, _id: sender._id.toString(), username: sender.username };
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
        const ownerID = mode === MESSAGE_MODES.GM ? (await this.getMembers(roomID))?.ownerID : undefined;
        const receivers = await this.socketsInRoom(roomID, [senderID, ...(ownerID ? [ownerID] : [])]);
        this.emitTo(receivers, 'chat-message', messageData);
    }
    
}