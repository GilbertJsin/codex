import MapDB from '../interfaces/MapDB';
import { MapGrid } from '../interfaces/TableEvents';

// The map's grid as everyone but the database knows it: null if it has none yet, or is a fit-to-screen map.
export const mapGrid = ({ kind, grid }: Pick<MapDB, 'kind' | 'grid'>): MapGrid | null => (kind === 'to-scale' && grid) || null;
