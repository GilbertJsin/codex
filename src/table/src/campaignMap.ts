import type { MapGrid } from '../../interfaces/TableEvents';

// As in src/interfaces/MapDB.ts.
export type MapKind = 'to-scale' | 'fit-to-screen';

// A map as src/util/mapAnswer.ts answers it.
export interface CampaignMap {
    id: string;
    name: string;
    kind: MapKind;
    width: number;
    height: number;
    // null if it has none yet, and always for a fit-to-screen map
    grid: MapGrid | null;
    imageUrl: string;
    thumbnailUrl: string;
}
