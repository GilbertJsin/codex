// Sent to the Campaign Owner, the Player whose character it was (none for an NPC) and the sender.
export default interface DeleteCharacterEmit {
    roomID: string; // the Campaign; dropped unless the sender has joined its room
    playerID?: string;
    characterID: string;
    isNPC: boolean;
}
