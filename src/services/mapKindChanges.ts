import { createAnnouncer } from "./announcer";

// Tells whoever is listening that a map's kind was set, as a map shown at the table gains or loses its grid with it.
// The socket server listens (see setUpSockets); maps.ts only announces, after the database change.

const mapKindChanges = createAnnouncer<{ campaignID: string, mapID: string }>('map kind changes');

export const onMapKindChange = mapKindChanges.listen;
export const announceMapKindChange = mapKindChanges.announce;
