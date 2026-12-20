// Sent to the Campaign Owner.
export default interface AddCharacterEmit {
    roomID: string; // the Campaign; dropped unless the sender has joined its room
    character: string;
}
