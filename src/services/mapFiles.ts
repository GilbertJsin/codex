import { randomUUID } from 'crypto';
import { rm, writeFile } from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import logger from '../logger';
import MapDB, { MapFile, MapImageFormat, MAP_FILES } from '../interfaces/MapDB';

// The maps' image files, in the folder MAPS_DIR. Each map has its image, exactly as uploaded, and a thumbnail,
// both named after the map's revision: nothing the User sends ends up in a path.

const DEFAULT_MAPS_DIR = 'maps';
const DEFAULT_MAX_MAP_SIZE_MB = 50;
const THUMBNAIL_SIZE = 320;
// 16383 x 16383. A small file can unpack to any size in memory, so the size of the file alone is no limit.
const MAX_PIXELS = 16383 * 16383;

export const configuredMapsDir = (): string => path.resolve(process.env.MAPS_DIR || DEFAULT_MAPS_DIR);

export const maxMapBytes = (): number => {
    const megabytes = Number(process.env.MAX_MAP_SIZE_MB || DEFAULT_MAX_MAP_SIZE_MB);
    if (!Number.isFinite(megabytes) || megabytes <= 0) {
        throw new Error(`MAX_MAP_SIZE_MB '${process.env.MAX_MAP_SIZE_MB}' is not a number above 0`);
    }
    return Math.floor(megabytes * 1024 * 1024);
};

export type ImageProblem = 'not-an-image' | 'too-many-pixels';

type StoredImage = Pick<MapDB, 'width' | 'height' | 'format' | 'revision'>;

export const mapFileName = ({ revision, format }: Pick<MapDB, 'revision' | 'format'>, file: MapFile): string =>
    file === 'image' ? `${revision}.${format}` : `${revision}.thumbnail.webp`;

export const mapFileType = ({ format }: Pick<MapDB, 'format'>, file: MapFile): string =>
    `image/${file === 'image' ? format : 'webp'}`;

// Goes by the first bytes, so that sharp is only ever given the formats accepted here.
const imageFormat = (content: Buffer): MapImageFormat | null => {
    if (content.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    if (content.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'jpeg';
    if (content.toString('latin1', 0, 4) === 'RIFF' && content.toString('latin1', 8, 12) === 'WEBP') return 'webp';
    return null;
};

// Making the thumbnail decodes the whole image, so a damaged one fails here rather than at the table.
const readImage = async (content: Buffer): Promise<ImageProblem | Omit<StoredImage, 'revision'> & { thumbnail: Buffer }> => {
    const format = imageFormat(content);
    if (!format) return 'not-an-image';
    try {
        const image = sharp(content, { autoOrient: true, failOn: 'error', limitInputPixels: false });
        const { autoOrient: { width, height } } = await image.metadata();
        if (width * height > MAX_PIXELS) return 'too-many-pixels';

        const thumbnail = await image
            .resize({ width: THUMBNAIL_SIZE, height: THUMBNAIL_SIZE, fit: 'inside', withoutEnlargement: true })
            .webp()
            .toBuffer();
        return { format, width, height, thumbnail };
    } catch (error) {
        logger.info({ error, format }, `could not read an uploaded ${format} image`);
        return 'not-an-image';
    }
};

export const removeMapFiles = async (map: Pick<MapDB, 'revision' | 'format'>): Promise<void> => {
    await Promise.all(MAP_FILES.map(file => rm(path.join(configuredMapsDir(), mapFileName(map, file)), { force: true })));
};

// Stores an uploaded image and its thumbnail, or says why it can't be a map, with nothing stored.
export const storeMapImage = async (content: Buffer): Promise<StoredImage | ImageProblem> => {
    const image = await readImage(content);
    if (typeof image === 'string') return image;

    const { thumbnail, ...rest } = image;
    const stored = { ...rest, revision: randomUUID() };
    try {
        await writeFile(path.join(configuredMapsDir(), mapFileName(stored, 'image')), content, { mode: 0o600, flag: 'wx' });
        await writeFile(path.join(configuredMapsDir(), mapFileName(stored, 'thumbnail')), thumbnail, { mode: 0o600, flag: 'wx' });
    } catch (error) {
        await removeMapFiles(stored);
        throw error;
    }
    return stored;
};
