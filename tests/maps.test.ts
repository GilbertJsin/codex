import request from 'supertest';
import sharp from 'sharp';
import { readdirSync } from 'fs';
import { Collection, Document, ObjectId } from 'mongodb';
import { getCollection } from '../src/db/Mongo';
import ownerRoutes from '../src/routes/OwnerRoutes';
import { buildApp, insertUser, makeToken, useTestDB } from './helpers';

useTestDB();

const app = buildApp();
app.use('/', ownerRoutes);

let ownerId: ObjectId;
let campaignId: string;

const picture = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: '#336699' } });

// too detailed to compress to nothing
const noise = () =>
    sharp({ create: { width: 100, height: 100, channels: 3, background: '#000', noise: { type: 'gaussian', mean: 128, sigma: 50 } } }).png().toBuffer();

const storedFiles = () => readdirSync(process.env.MAPS_DIR!);

const insertCampaign = async (owner: ObjectId, players: ObjectId[] = []) => {
    const campaigns = <Collection<Document>> await getCollection('campaigns');
    const { insertedId } = await campaigns.insertOne({
        name: 'Vault', system: 'D&D 5E', owner, players: players.map(playerID => ({ playerID })), npcs: [], monsters: [],
    });
    return insertedId.toString();
};

const upload = (file: Buffer, query: object = { name: 'Crypt', kind: 'to-scale' }, token = makeToken(ownerId, 'owner'), campaign = campaignId) =>
    request(app).post(`/api/table/${campaign}/maps`).query(query)
        .set('Authorization', `Bearer ${token}`).set('Content-Type', 'application/octet-stream').send(file);

const list = (token = makeToken(ownerId, 'owner'), campaign = campaignId) =>
    request(app).get(`/api/table/${campaign}/maps`).set('Authorization', `Bearer ${token}`);

beforeEach(async () => {
    await (await getCollection('campaigns'))!.deleteMany({});
    await (await getCollection('maps'))!.deleteMany({});
    ownerId = await insertUser('owner');
    campaignId = await insertCampaign(ownerId);
});

describe('uploading a map', () => {
    it.each([
        ['PNG', () => picture(300, 200).png().toBuffer()],
        ['JPEG', () => picture(300, 200).jpeg().toBuffer()],
        ['WebP', () => picture(300, 200).webp().toBuffer()],
    ])('adds a %s to the Campaign\'s maps, with its size in pixels', async (_, file) => {
        const uploaded = await upload(await file());

        expect(uploaded.status).toBe(201);
        expect(uploaded.body).toMatchObject({ name: 'Crypt', kind: 'to-scale', width: 300, height: 200 });
        const listed = await list();
        expect(listed.status).toBe(200);
        expect(listed.body).toHaveLength(1);
        expect(listed.body[0]).toMatchObject({ id: uploaded.body.id, name: 'Crypt', kind: 'to-scale', width: 300, height: 200 });
    });

    it('gives a photo stored on its side the size it is shown at', async () => {
        const sideways = await picture(300, 200).jpeg().withMetadata({ orientation: 6 }).toBuffer();

        expect((await upload(sideways)).body).toMatchObject({ width: 200, height: 300 });
    });

    it.each([
        ['text', async () => Buffer.from('not a picture')],
        ['an empty file', async () => Buffer.alloc(0)],
        ['an SVG', async () => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>')],
        ['a GIF', () => picture(30, 20).gif().toBuffer()],
        ['a PNG cut short', async () => (await noise()).subarray(0, 2000)],
    ])('refuses %s, whatever its name and type say, and stores nothing', async (_, file) => {
        const before = storedFiles();

        const res = await upload(await file(), { name: 'crypt.png', kind: 'to-scale' }).set('Content-Type', 'image/png');

        expect(res.status).toBe(415);
        expect(res.body).toEqual({ code: 'not_an_image' });
        expect((await list()).body).toEqual([]);
        expect(storedFiles()).toEqual(before);
    });

    it('refuses JSON sent as the file', async () => {
        const res = await request(app).post(`/api/table/${campaignId}/maps`).query({ name: 'Crypt', kind: 'to-scale' })
            .set('Authorization', `Bearer ${makeToken(ownerId, 'owner')}`).send({ not: 'a picture' });

        expect(res.status).toBe(415);
    });

    it('refuses a file over MAX_MAP_SIZE_MB, and stores nothing', async () => {
        const before = storedFiles();
        const file = await noise();
        process.env.MAX_MAP_SIZE_MB = String((file.length - 1) / 1024 / 1024);
        try {
            const res = await upload(file);

            expect(res.status).toBe(413);
            expect(res.body).toEqual({ code: 'too_large', maxBytes: file.length - 1 });
        } finally {
            process.env.MAX_MAP_SIZE_MB = '';
        }
        expect((await list()).body).toEqual([]);
        expect(storedFiles()).toEqual(before);
        expect((await upload(file)).status).toBe(201);
    });

    it('says when an image has too many pixels, rather than calling it damaged', async () => {
        const huge = await sharp({ create: { width: 17000, height: 16500, channels: 3, background: '#000' }, limitInputPixels: false })
            .png({ compressionLevel: 1 }).toBuffer();

        const res = await upload(huge);

        expect(res.status).toBe(413);
        expect(res.body).toEqual({ code: 'too_many_pixels' });
        expect((await list()).body).toEqual([]);
    });

    it.each([
        ['no name', { kind: 'to-scale' }],
        ['a blank name', { name: '  ', kind: 'to-scale' }],
        ['a name over 100 characters', { name: 'x'.repeat(101), kind: 'to-scale' }],
        ['two names', { name: ['a', 'b'], kind: 'to-scale' }],
        ['no kind', { name: 'Crypt' }],
        ['an unknown kind', { name: 'Crypt', kind: 'huge' }],
    ])('refuses %s', async (_, query) => {
        const res = await upload(await picture(30, 20).png().toBuffer(), query);

        expect(res.status).toBe(400);
        expect((await list()).body).toEqual([]);
    });
});

describe('a map\'s files', () => {
    const link = async (which: 'imageUrl' | 'thumbnailUrl') => <string> (await list()).body[0][which];

    it('are served from the links in the list, without an Authorization header', async () => {
        const file = await picture(1000, 500).jpeg().toBuffer();
        await upload(file);

        const image = await request(app).get(await link('imageUrl'));
        expect(image.status).toBe(200);
        expect(image.headers['content-type']).toBe('image/jpeg');
        expect(image.headers['x-content-type-options']).toBe('nosniff');
        expect(Buffer.compare(image.body, file)).toBe(0);

        const thumbnail = await request(app).get(await link('thumbnailUrl'));
        expect(thumbnail.status).toBe(200);
        expect(await sharp(thumbnail.body).metadata()).toMatchObject({ format: 'webp', width: 320, height: 160 });
    });

    it('can be asked for in ranges', async () => {
        const file = await noise();
        await upload(file);

        const res = await request(app).get(await link('imageUrl')).set('Range', 'bytes=10-19');

        expect(res.status).toBe(206);
        expect(res.headers['content-range']).toBe(`bytes 10-19/${file.length}`);
        expect(Buffer.compare(res.body, file.subarray(10, 20))).toBe(0);
    });

    it('answer a range past the end as one', async () => {
        const file = await noise();
        await upload(file);

        const res = await request(app).get(await link('imageUrl')).set('Range', `bytes=${file.length}-`);

        expect(res.status).toBe(416);
        expect(res.headers['content-range']).toBe(`bytes */${file.length}`);
    });

    it('are refused once the link is over 10 minutes old', async () => {
        await upload(await noise());
        const url = await link('imageUrl');
        const later = Date.now() + 11 * 60 * 1000;
        const clock = jest.spyOn(Date, 'now').mockReturnValue(later);
        try {
            expect((await request(app).get(url)).status).toBe(404);
        } finally {
            clock.mockRestore();
        }
    });

    it('are refused without a link Codex signed for them', async () => {
        await upload(await noise());
        const url = await link('imageUrl');
        const accessToken = makeToken(ownerId, 'owner');

        for (const bad of [url.slice(0, -4) + 'AAAA', '/api/map-files/nonsense', `/api/map-files/${accessToken}`]) {
            expect((await request(app).get(bad)).status).toBe(404);
        }
    });

    it('have links that are no use as an access token', async () => {
        await upload(await noise());
        const token = (await link('imageUrl')).split('/').pop()!;

        expect((await list(token)).status).toBe(401);
    });
});

const change = (mapId: string, body: object, token = makeToken(ownerId, 'owner'), campaign = campaignId) =>
    request(app).patch(`/api/table/${campaign}/maps/${mapId}`).set('Authorization', `Bearer ${token}`).send(body);

const remove = (mapId: string, token = makeToken(ownerId, 'owner'), campaign = campaignId) =>
    request(app).delete(`/api/table/${campaign}/maps/${mapId}`).set('Authorization', `Bearer ${token}`);

const uploadedMap = async () => (await upload(await noise())).body;

describe('changing a map', () => {
    it('renames it', async () => {
        const { id } = await uploadedMap();

        const res = await change(id, { name: ' Lower Crypt ' });

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ id, name: 'Lower Crypt', kind: 'to-scale' });
        expect((await list()).body[0]).toMatchObject({ id, name: 'Lower Crypt', kind: 'to-scale' });
    });

    it('changes its kind', async () => {
        const { id } = await uploadedMap();

        expect((await change(id, { kind: 'fit-to-screen' })).status).toBe(200);
        expect((await list()).body[0]).toMatchObject({ id, name: 'Crypt', kind: 'fit-to-screen' });
    });

    it.each([
        ['nothing', {}],
        ['a blank name', { name: ' ' }],
        ['an unknown kind', { name: 'Lower Crypt', kind: 'huge' }],
        ['a kind that is not text', { kind: { $ne: 1 } }],
    ])('refuses %s, and changes nothing', async (_, body) => {
        const { id } = await uploadedMap();

        expect((await change(id, body)).status).toBe(400);
        expect((await list()).body[0]).toMatchObject({ name: 'Crypt', kind: 'to-scale' });
    });
});

describe('deleting a map', () => {
    it('takes it off the list and deletes its files, and no other map\'s', async () => {
        const before = storedFiles();
        const kept = await uploadedMap();
        const withKept = storedFiles();
        const { id, imageUrl } = await uploadedMap();
        expect(storedFiles().length).toBeGreaterThan(withKept.length);

        expect((await remove(id)).status).toBe(204);

        expect((await list()).body.map((map: { id: string }) => map.id)).toEqual([kept.id]);
        expect(storedFiles()).toEqual(withKept);
        expect(withKept.length).toBeGreaterThan(before.length);
        expect((await request(app).get(imageUrl)).status).toBe(404);
        expect((await remove(id)).status).toBe(404);
    });
});

describe('deleting a Campaign', () => {
    it('deletes all its maps and their files, and no other Campaign\'s', async () => {
        const otherCampaign = await insertCampaign(ownerId);
        const other = (await upload(await noise(), undefined, undefined, otherCampaign)).body;
        const withOther = storedFiles();
        const { imageUrl } = await uploadedMap();
        await uploadedMap();

        const res = await request(app).post('/api/delete-campaign').set('Authorization', `Bearer ${makeToken(ownerId, 'owner')}`).send({ campaignID: campaignId });

        expect(res.status).toBe(200);
        expect(storedFiles()).toEqual(withOther);
        expect((await request(app).get(imageUrl)).status).toBe(404);
        expect(await (await getCollection('maps'))!.countDocuments({ campaignID: new ObjectId(campaignId) })).toBe(0);
        expect((await list(undefined, otherCampaign)).body).toMatchObject([{ id: other.id }]);
    });
});

describe('deleting a Campaign while maps are still being uploaded to it', () => {
    it('leaves none of them behind', async () => {
        const before = storedFiles();
        const file = await picture(2000, 2000).png().toBuffer();

        const [deleted, ...uploads] = await Promise.all([
            request(app).post('/api/delete-campaign').set('Authorization', `Bearer ${makeToken(ownerId, 'owner')}`).send({ campaignID: campaignId }),
            ...[1, 2, 3, 4].map(() => upload(file)),
        ]);

        expect(deleted.status).toBe(200);
        for (const res of uploads) expect([201, 404]).toContain(res.status);
        expect(storedFiles()).toEqual(before);
        expect(await (await getCollection('maps'))!.countDocuments({})).toBe(0);
    });
});

describe('every map route', () => {
    let playerId: ObjectId;
    let strangerId: ObjectId;
    let mapId: string;

    beforeEach(async () => {
        playerId = await insertUser('player');
        strangerId = await insertUser('stranger');
        campaignId = await insertCampaign(ownerId, [playerId]);
        mapId = (await uploadedMap()).id;
    });

    const everyRoute = async (token: string, campaign = campaignId) => [
        await list(token, campaign),
        await upload(await noise(), undefined, token, campaign),
        await change(mapId, { name: 'Mine now' }, token, campaign),
        await remove(mapId, token, campaign),
    ];

    const expectUntouched = async (filesBefore: string[]) => {
        expect((await list()).body).toMatchObject([{ id: mapId, name: 'Crypt' }]);
        expect(storedFiles()).toEqual(filesBefore);
    };

    it('answers a Player, a stranger and an unknown Campaign alike, and stores and changes nothing', async () => {
        const files = storedFiles();
        const refusals = [
            ...await everyRoute(makeToken(playerId, 'player')),
            ...await everyRoute(makeToken(strangerId, 'stranger')),
            ...await everyRoute(makeToken(ownerId, 'owner'), new ObjectId().toString()),
        ];

        for (const res of refusals) {
            expect(res.status).toBe(404);
            expect(res.body).toEqual({ code: 'not_available' });
        }
        await expectUntouched(files);
    });

    it('refuses a request without a valid token', async () => {
        const files = storedFiles();

        for (const res of await everyRoute('nonsense')) expect(res.status).toBe(401);
        expect((await request(app).get(`/api/table/${campaignId}/maps`)).status).toBe(403);
        await expectUntouched(files);
    });

    it('refuses the Campaign Owner of another Campaign a map id from this one', async () => {
        const files = storedFiles();
        const token = makeToken(strangerId, 'stranger');
        const theirs = await insertCampaign(strangerId);

        expect((await list(token, theirs)).body).toEqual([]);
        for (const res of [await change(mapId, { name: 'Mine now' }, token, theirs), await remove(mapId, token, theirs)]) {
            expect(res.status).toBe(404);
            expect(res.body).toEqual({ code: 'not_available' });
        }
        await expectUntouched(files);
    });

    it('answers a map id that is not one as not available', async () => {
        expect((await change('not-an-id', { name: 'x' })).status).toBe(404);
        expect((await remove('not-an-id')).status).toBe(404);
    });
});
