import { MapKind, MAP_KINDS } from '../interfaces/MapDB';

// the same in src/table/src/MapsPanel.tsx
const MAX_NAME_LENGTH = 100;

// What a User typed as a map's name, tidied; null if it can't be one.
export const parseMapName = (value: unknown): string | null => {
    if (typeof value !== 'string') return null;
    const name = value.trim();
    return name.length > 0 && name.length <= MAX_NAME_LENGTH ? name : null;
};

export const parseMapKind = (value: unknown): MapKind | null => MAP_KINDS.find(kind => kind === value) ?? null;
