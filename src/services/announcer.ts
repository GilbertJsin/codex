import logger from "../logger";

// One kind of news that one part of Codex announces and others listen for, so the announcer needs nothing from them.
// A listener that throws, or whose promise rejects, is logged; the announcer and the other listeners carry on.
export const createAnnouncer = <News>(name: string) => {
    const listeners = new Set<(news: News) => void | Promise<void>>();
    const failed = (err: unknown) => logger.error({ error: err }, `a listener for ${name} failed`);

    return {
        listen: (listener: (news: News) => void | Promise<void>) => {
            listeners.add(listener);
        },
        announce: (news: News) => {
            listeners.forEach(listener => {
                try {
                    Promise.resolve(listener(news)).catch(failed);
                } catch (err) {
                    failed(err);
                }
            });
        },
    };
};
