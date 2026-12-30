import { createAnnouncer } from "./announcer";

// Tells whoever is listening that a map was deleted, so that it doesn't stay shown at the table.
// The socket server listens (see setUpSockets); maps.ts only announces, after the database change.

const mapRemovals = createAnnouncer<{ campaignID: string, mapID: string }>('map removals');

export const onMapRemoval = mapRemovals.listen;
export const announceMapRemoval = mapRemovals.announce;
