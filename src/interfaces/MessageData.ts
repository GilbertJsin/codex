import LangData from "./LangData";
import { RollResultData } from "./RollResultData";
import SkillCheckInfo from "./SkillCheckInfo";
import type UserSimple from "./UserSimple";

export default interface MessageData {
    senderInfo: UserSimple;
    messageText: string;
    messageID?: string;
    gameID: string;
    timestamp?: string;
    messageMode: number;
    // the server works these out from messageText; the client's own are dropped
    rollResult?: RollResultData,
    langData?: LangData,
    skillCheckInfo?: SkillCheckInfo,
}