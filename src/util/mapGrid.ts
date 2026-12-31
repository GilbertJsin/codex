import MapDB from '../interfaces/MapDB';
import { DisplayView, MapGrid } from '../interfaces/TableEvents';

// The map's grid as everyone but the database knows it: null if it has none yet, or is a fit-to-screen map.
export const mapGrid = ({ kind, grid }: Pick<MapDB, 'kind' | 'grid'>): MapGrid | null => (kind === 'to-scale' && grid) || null;

// The part of the map on the Tabletop Display, likewise: null if none was sent yet, or it is a fit-to-screen map.
export const mapView = ({ kind, view }: Pick<MapDB, 'kind' | 'view'>): DisplayView | null => (kind === 'to-scale' && view) || null;
