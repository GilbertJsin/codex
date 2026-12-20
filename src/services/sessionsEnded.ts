// Tells whoever is listening which Sessions just ended (signed out, or revoked by a password change or reset),
// so that what hangs off a Session, such as its game connections, ends with it.
// The socket server listens (see setUpSockets); sessions.ts only announces, and needs nothing from socket.io.

export type SessionsEndedListener = (sessionIds: string[]) => void;

const listeners = new Set<SessionsEndedListener>();

// Returns a function that stops listening.
export const onSessionsEnded = (listener: SessionsEndedListener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export const announceSessionsEnded = (sessionIds: string[]) => {
    if (sessionIds.length === 0) return;
    listeners.forEach(listener => listener(sessionIds));
};
