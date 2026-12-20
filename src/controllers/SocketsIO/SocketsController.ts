import { Socket } from "socket.io";
import SocketIO from "../../interfaces/SocketIO";
import { getCollection } from "../../db/Mongo";
import { Collection, Document, ObjectId, WithId } from "mongodb";
import Campaign from "../../interfaces/Campaign";
import { DateTime } from "luxon";
import MessageData from "../../interfaces/MessageData";
import JoinRoomEmit, { JoinRoomAck } from "../../interfaces/emits/JoinRoomEmit";
import { SocketUser, userRoom } from "../../sockets";
import ChangeCharacterEmit from "../../interfaces/emits/ChangeCharacterEmit";
import AddCharacterEmit from "../../interfaces/emits/AddCharacterEmit";
import DeleteCharacterEmit from "../../interfaces/emits/DeleteCharacterEmit";
import ACKUserJoinEmit from "../../interfaces/emits/ACKUserJoinEmit";
import ACKOwnerJoinEmit from "../../interfaces/emits/ACKOwnerJoinEmit";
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

    // The Campaign's Owner and Players, by User id; null if there is no such Campaign.
    private async getMembers(campaignID: unknown) {
        if (typeof campaignID !== 'string' || !ObjectId.isValid(campaignID)) {
            return null;
        }
        const campaignsCollection = <Collection<Document>> await getCollection('campaigns');
        const campaign = <Campaign | null> await campaignsCollection.findOne({ _id: new ObjectId(campaignID) });
        if (!campaign) {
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

    public async changeCharacter(_: Socket, data: ChangeCharacterEmit) {
        this.io.to(data.receiverSocketID).emit('change-character', data.character);
    }

    public async addCharacter(_: Socket, data: AddCharacterEmit) {
        this.io.to(data.ownerSocketID).emit('add-character', data.character);
    }

    public async deleteCharacter(socket: Socket, data: DeleteCharacterEmit) {
        const recipientSocketIDs = [...new Set([data.ownerSocketID, data.userSocketID, socket.id])].filter((socketID): socketID is string => !!socketID);
        this.io.to(recipientSocketIDs).emit('delete-character', data.characterID, data.isNPC);
    }

    /**
     * Starts the 'user-joined-room' process, so the owner (if they have active socket) can get user's paired ids
     * Also the users (again, if they are active) can get owner's socket id
     * Pretty much puts keeping track of sockets onto individual clients, so the server can chill
     */
    public async joinRoom(socket: Socket, data: Partial<JoinRoomEmit> | undefined, ack: (answer: JoinRoomAck) => void) {
        const userID = (<SocketUser> socket.data.user)._id.toString();
        const members = await this.getMembers(data?.roomID);
        const isOwner = userID === members?.ownerID;

        // checked only here: later events trust the socket's membership of the room
        if (!members || (!isOwner && !members.playerIDs.includes(userID))) {
            logger.info({ userID, roomID: data?.roomID }, `user '${userID}' refused socket room: not in the campaign`);
            return ack({ ok: false, code: 'not_in_campaign' });
        }
        const roomID = members.campaignID;

        logger.info({ userID, roomID }, `user '${userID}' joined socket room '${roomID}' successfully`);

        this.io.to(roomID).emit('user-joined-room', { userID, socketID: socket.id, isOwner });
        socket.join(roomID);
        ack({ ok: true });
    }

    public async ackUserJoin(_: Socket, data: ACKUserJoinEmit) {
        this.io.to(data.joinedUserSocketID).emit('ack-join', data.ownerSocketID);
    }

    public async ackOwnerJoin(_: Socket, data: ACKOwnerJoinEmit) {
        this.io.to(data.ownerSocketID).emit('ack-owner-join', { userID: data.userID, socketID: data.socketID });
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
        if (receivers.length > 0) {
            this.io.to(receivers).emit('chat-message', messageData);
        }
    }
    
}