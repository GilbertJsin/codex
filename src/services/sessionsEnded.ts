import { createAnnouncer } from "./announcer";

// Tells whoever is listening which Sessions just ended (signed out, or revoked by a password change or reset),
// so that what hangs off a Session, such as its sockets, ends with it.
// The socket server listens (see setUpSockets); sessions.ts only announces, and needs nothing from socket.io.

const sessionsEnded = createAnnouncer<string[]>('ended sessions');

export const onSessionsEnded = sessionsEnded.listen;

export const announceSessionsEnded = (sessionIds: string[]) => {
    if (sessionIds.length === 0) return;
    sessionsEnded.announce(sessionIds);
};
