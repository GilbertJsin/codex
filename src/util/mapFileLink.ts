import jwt from 'jsonwebtoken';
import MapDB from '../interfaces/MapDB';
import { MapFile, MAP_FILES } from '../services/mapFiles';
import { codexIssuer } from './issuer';
import { SIGNING_ALGORITHM, signingKeys } from './signingKeys';
import { verifySignedToken } from './verifyAccessToken';

// <img> and <video> can't send an Authorization header, and access tokens must not go in URLs. So a file's URL
// holds a token of its own: signed by Codex, good for that one file only and for a short while. Its audience
// keeps it and access tokens from ever passing for each other.
const MAP_FILE_AUDIENCE = 'codex-map-file';
const LINK_LIFETIME_SECONDS = 600;

export interface MapFileLink {
    mapID: string,
    revision: string,
    file: MapFile,
}

export const mapFileUrl = ({ _id, revision }: Pick<MapDB, '_id' | 'revision'>, file: MapFile): string => {
    const { privateKey, kid } = signingKeys().current;
    const token = jwt.sign({ revision, file }, privateKey, {
        algorithm: SIGNING_ALGORITHM,
        keyid: kid,
        subject: _id.toString(),
        issuer: codexIssuer(),
        audience: MAP_FILE_AUDIENCE,
        expiresIn: LINK_LIFETIME_SECONDS,
    });
    return `/api/map-files/${token}`;
};

// What the token in a file's URL is good for; null if it isn't valid, or no longer.
export const readMapFileLink = (token: string): MapFileLink | null => {
    try {
        const { sub, revision, file } = verifySignedToken(token, [MAP_FILE_AUDIENCE]);
        if (!sub || typeof revision !== 'string' || !MAP_FILES.includes(file)) return null;
        return { mapID: sub, revision, file };
    } catch {
        return null;
    }
};
