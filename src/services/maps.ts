import { Collection, ObjectId } from 'mongodb';
import { getCollection } from '../db/Mongo';
import Campaign from '../interfaces/Campaign';
import MapDB from '../interfaces/MapDB';
import { DisplayView, MapGrid } from '../interfaces/TableEvents';
import { MapFileLink } from '../util/mapFileLink';
import { announceMapKindChange } from './mapKindChanges';
import { announceMapRemoval } from './mapRemovals';
import { ImageProblem, removeMapFiles, storeMapImage } from './mapFiles';

// A Campaign's maps: the maps collection and the files in MAPS_DIR, kept in step, and which one is shown.
// Every lookup but a signed link's goes by the Campaign as well as the map, so a map id from another Campaign finds nothing.

const mapsCollection = async () => <Collection<MapDB>> <unknown> await getCollection('maps');

export const listMaps = async (campaignID: ObjectId): Promise<MapDB[]> =>
    (await mapsCollection()).find({ campaignID }).sort({ _id: 1 }).toArray();

type NewMap = Pick<MapDB, 'name' | 'kind'>;

export const addMap = async (campaignID: ObjectId, { name, kind }: NewMap, content: Buffer): Promise<MapDB | ImageProblem | 'no-campaign'> => {
    const image = await storeMapImage(content);
    if (typeof image === 'string') return image;

    const map: MapDB = { _id: new ObjectId(), campaignID, name, kind, ...image };
    try {
        await (await mapsCollection()).insertOne(map);
    } catch (error) {
        await removeMapFiles(map);
        throw error;
    }

    // deleted while the image was uploading or being read, so after its maps were
    const campaign = await (await getCollection('campaigns'))?.findOne({ _id: campaignID }, { projection: { _id: 1 } });
    if (!campaign) {
        await deleteMap(campaignID, map._id);
        return 'no-campaign';
    }
    return map;
};

export const updateMap = async (campaignID: ObjectId, mapID: ObjectId, changes: Partial<NewMap>): Promise<MapDB | null> => {
    const map = (await (await mapsCollection()).findOneAndUpdate({ _id: mapID, campaignID }, { $set: changes }, { returnDocument: 'after' })).value;
    if (map && changes.kind) announceMapKindChange({ campaignID: campaignID.toString(), mapID: mapID.toString() });
    return map;
};

export const setMapGrid = async (campaignID: ObjectId, mapID: ObjectId, grid: MapGrid): Promise<'set' | 'no-map' | 'not-to-scale'> => {
    const maps = await mapsCollection();
    const { matchedCount } = await maps.updateOne({ _id: mapID, campaignID, kind: 'to-scale' }, { $set: { grid } });
    if (matchedCount) return 'set';
    return await maps.findOne({ _id: mapID, campaignID }) ? 'not-to-scale' : 'no-map';
};

export const setMapView = async (campaignID: ObjectId, mapID: ObjectId, view: DisplayView): Promise<'set' | 'no-map' | 'not-to-scale' | 'no-grid'> => {
    const maps = await mapsCollection();
    const { matchedCount } = await maps.updateOne({ _id: mapID, campaignID, kind: 'to-scale', grid: { $exists: true } }, { $set: { view } });
    if (matchedCount) return 'set';
    const map = await maps.findOne({ _id: mapID, campaignID });
    if (!map) return 'no-map';
    return map.kind === 'to-scale' ? 'no-grid' : 'not-to-scale';
};

// Files first: if that fails the map is still listed, so deleting it can be tried again.
const deleteMapAndFiles = async (map: MapDB) => {
    await removeMapFiles(map);
    await (await mapsCollection()).deleteOne({ _id: map._id });
    announceMapRemoval({ campaignID: map.campaignID.toString(), mapID: map._id.toString() });
};

// False if the Campaign has no such map.
export const deleteMap = async (campaignID: ObjectId, mapID: ObjectId): Promise<boolean> => {
    const map = await (await mapsCollection()).findOne({ _id: mapID, campaignID });
    if (!map) return false;
    await deleteMapAndFiles(map);
    return true;
};

export const deleteCampaignMaps = async (campaignID: ObjectId): Promise<void> => {
    for (const map of await listMaps(campaignID)) await deleteMapAndFiles(map);
};

// The map a signed link is for; none once the map is deleted or has a new file.
export const findLinkedMap = async ({ mapID, revision }: MapFileLink): Promise<MapDB | null> =>
    (await mapsCollection()).findOne({ _id: new ObjectId(mapID), revision });

// The one map a Campaign shows at the table is kept on the Campaign, as shownMapID.
const campaignsCollection = async () => <Collection<Campaign>> <unknown> await getCollection('campaigns');

export const findShownMap = async (campaignID: ObjectId): Promise<MapDB | null> => {
    const campaign = await (await campaignsCollection()).findOne({ _id: campaignID }, { projection: { shownMapID: 1 } });
    return campaign?.shownMapID ? (await mapsCollection()).findOne({ _id: campaign.shownMapID, campaignID }) : null;
};

// The map now shown; null, with nothing changed, if the Campaign has no such map.
export const setShownMap = async (campaignID: ObjectId, mapID: ObjectId): Promise<MapDB | null> => {
    const map = await (await mapsCollection()).findOne({ _id: mapID, campaignID });
    if (map) await (await campaignsCollection()).updateOne({ _id: campaignID }, { $set: { shownMapID: mapID } });
    return map;
};

export const clearShownMap = async (campaignID: ObjectId): Promise<void> => {
    await (await campaignsCollection()).updateOne({ _id: campaignID }, { $unset: { shownMapID: '' } });
};

// Shows no map any more, if this is the one shown. False if it isn't.
export const unsetShownMap = async (campaignID: ObjectId, mapID: ObjectId): Promise<boolean> =>
    (await (await campaignsCollection()).updateOne({ _id: campaignID, shownMapID: mapID }, { $unset: { shownMapID: '' } })).modifiedCount > 0;
