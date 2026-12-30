// Runs the tasks given for one key one at a time, in the order they were given; different keys don't wait for each other.
export const createTaskQueues = () => {
    const last = new Map<string, Promise<void>>();

    return <T>(key: string, task: () => Promise<T>): Promise<T> => {
        const result = (last.get(key) ?? Promise.resolve()).then(task);
        // a task that fails is its caller's concern, not the next one's
        const done = result.then(() => {}, () => {}).then(() => {
            if (last.get(key) === done) last.delete(key);
        });
        last.set(key, done);
        return result;
    };
};
