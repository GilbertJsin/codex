import { ObjectId } from "mongodb";
import { DisplayView, MapGrid } from "./TableEvents";

// to-scale: 1 square is 1 inch on the Tabletop Display. fit-to-screen: a world map or picture, with no grid, Bases or Miniatures.
export const MAP_KINDS = ['to-scale', 'fit-to-screen'] as const;
export type MapKind = typeof MAP_KINDS[number];

export type MapImageFormat = 'png' | 'jpeg' | 'webp';

// Each map's files: the image as uploaded, and a small one to list it by.
export const MAP_FILES = ['image', 'thumbnail'] as const;
export type MapFile = typeof MAP_FILES[number];

// A map of a Campaign, a battlemap if its kind is to-scale, as stored in the maps collection. Its files are in MAPS_DIR (services/mapFiles.ts).
export default interface MapDB {
    _id: ObjectId,
    campaignID: ObjectId,
    name: string,
    kind: MapKind,
    // in pixels, the way up it is shown
    width: number,
    height: number,
    format: MapImageFormat,
    // names the files; a new file gets a new one
    revision: string,
    // Not there until it is set. Kept while the map is fit-to-screen, which has none, in case it is changed back: read it with mapGrid (util/mapGrid.ts).
    grid?: MapGrid,
    // the same goes for the part of it on the Tabletop Display: read it with mapView
    view?: DisplayView,
}
