// For a value that changes faster than it can be saved, such as a slider's: saves one at a time, and skips to the
// latest once each is answered. onSettled says whether that latest one was saved.
export const latestOnly = <Value>(save: (value: Value) => Promise<boolean>, onSettled: (saved: boolean) => void) => {
    let waiting: { value: Value } | null = null;
    let saving = false;

    return async (value: Value) => {
        waiting = { value };
        if (saving) return;
        saving = true;
        let saved = false;
        while (waiting) {
            const next: Value = (waiting as { value: Value }).value;
            waiting = null;
            saved = await save(next);
        }
        saving = false;
        onSettled(saved);
    };
};
