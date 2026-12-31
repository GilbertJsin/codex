import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { parseSavedTvs, type SavedTvs } from './calibration';

const KEY = 'codex-tabletop-tvs';

// browsers can refuse any use of the storage, not just a full one
const read = (): string | null => {
    try {
        return localStorage.getItem(KEY);
    } catch {
        return null;
    }
};

// the storage event only reaches the other windows
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    window.addEventListener('storage', listener);
    return () => {
        listeners.delete(listener);
        window.removeEventListener('storage', listener);
    };
};

// The calibrated TVs this browser remembers, the same in all its windows.
export const useSavedTvs = () => {
    const text = useSyncExternalStore(subscribe, read);
    const saved = useMemo(() => parseSavedTvs(text), [text]);

    // false if the browser would not store it
    const change = useCallback((update: (saved: SavedTvs) => SavedTvs): boolean => {
        try {
            localStorage.setItem(KEY, JSON.stringify(update(parseSavedTvs(read()))));
        } catch {
            return false;
        }
        listeners.forEach(listener => listener());
        return true;
    }, []);

    return { saved, change };
};
