// What a skill check or other sheet roll says about itself, shown with the chat message. All of it comes from the
// client, except characterName, which the server keeps only if it can tell the sender may use it.
export default interface SkillCheckInfo {
    characterName: string,
    skillName: string,
    entityID?: string,
    flag?: string,
    diceAccent?: 'roll-over' | 'roll-under',
    target?: number
}
