// For a value that changes faster than it can be saved, such as a slider's: saves one at a time, and skips to the
// latest once each is answered. onSettled gets that latest one, and whether it was saved.
export const latestOnly = <Value>(save: (value: Value) => Promise<boolean>, onSettled: (saved: boolean, value: Value) => void) => {
    let waiting: { value: Value } | null = null;
    let saving = false;

    return async (value: Value) => {
        waiting = { value };
        if (saving) return;
        saving = true;
        let saved = false;
        let latest = value;
        while (waiting) {
            latest = (waiting as { value: Value }).value;
            waiting = null;
            saved = await save(latest);
        }
        saving = false;
        onSettled(saved, latest);
    };
};
