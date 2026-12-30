import MapDB from '../interfaces/MapDB';
import { mapFileUrl } from './mapFileLink';

// A map as the API answers it, with short-lived links to its files.
export const mapAnswer = (map: MapDB) => ({
    id: map._id.toString(),
    name: map.name,
    kind: map.kind,
    width: map.width,
    height: map.height,
    imageUrl: mapFileUrl(map, 'image'),
    thumbnailUrl: mapFileUrl(map, 'thumbnail'),
});
