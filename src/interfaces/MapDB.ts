import { ObjectId } from "mongodb";

// to-scale: 1 square is 1 inch on the Tabletop Display. fit-to-screen: a world map or picture, with no grid, Bases or Miniatures.
export const MAP_KINDS = ['to-scale', 'fit-to-screen'] as const;
export type MapKind = typeof MAP_KINDS[number];

export type MapImageFormat = 'png' | 'jpeg' | 'webp';

// A battlemap of a Campaign, as stored in the maps collection. Its files are in MAPS_DIR (services/mapFiles.ts).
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
}
