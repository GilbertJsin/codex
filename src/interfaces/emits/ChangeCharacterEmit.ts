import Character from "../Character";

// Who a client event is for: the Campaign Owner, or one of the Campaign's Players by User id.
export type Addressee = 'owner' | { playerID: string };

export default interface ChangeCharacterEmit {
    roomID: string; // the Campaign; dropped unless the sender has joined its room
    to: Addressee;
    character: Character;
    isNPC?: boolean;
}
