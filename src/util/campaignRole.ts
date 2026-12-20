import { ObjectId } from "mongodb";
import Campaign from "../interfaces/Campaign";

// A User's role in a Campaign (GLOSSARY.md): its Campaign Owner, one of its Players, or neither.
export type CampaignRole = 'owner' | 'player' | 'none';

export const campaignRole = (campaign: Pick<Campaign, 'owner' | 'players'> | null, userId: ObjectId): CampaignRole => {
    if (! campaign) {
        return 'none';
    }
    if (campaign.owner.equals(userId)) {
        return 'owner';
    }
    return campaign.players.some(p => p.playerID.equals(userId)) ? 'player' : 'none';
};
