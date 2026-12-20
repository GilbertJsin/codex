// Tells whoever is listening that people were removed from a Campaign: one Player kicked, or everyone because the
// Campaign was deleted, so that what they still hold of it, such as their sockets in its room, goes too.
// The socket server listens (see setUpSockets); the HTTP controllers only announce, and need nothing from socket.io.
// Announce after the database change, so that a socket that tries to join again is refused.

export type CampaignRemoval =
    | { kind: 'player-kicked', campaignID: string, playerID: string }
    | { kind: 'campaign-deleted', campaignID: string };

export type CampaignRemovalListener = (removal: CampaignRemoval) => void;

const listeners = new Set<CampaignRemovalListener>();

// Returns a function that stops listening.
export const onCampaignRemoval = (listener: CampaignRemovalListener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export const announceCampaignRemoval = (removal: CampaignRemoval) => {
    listeners.forEach(listener => listener(removal));
};
