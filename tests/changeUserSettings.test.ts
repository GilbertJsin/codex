import { ObjectId } from 'mongodb';
import request from 'supertest';
import { createUser } from '../src/services/users';
import { buildApp, insertUser, makeToken, useTestDB } from './helpers';

useTestDB();

const app = buildApp();
const STORED = { pfpID: 'cat', pfpColor: '000000' };
let userID: ObjectId;

beforeEach(async () => {
    userID = await insertUser('player', { settings: STORED });
});

const save = (body: object, _id = userID) => request(app).post('/api/change-user-settings')
    .set('Authorization', `Bearer ${makeToken(_id, 'player')}`)
    .send(body);

const settingsOnDashboard = async (_id = userID) => {
    const res = await request(app).get('/api/dashboard').set('Authorization', `Bearer ${makeToken(_id, 'player')}`);
    expect(res.status).toBe(200);
    return res.body.userInfo.settings;
};

describe('change user settings', () => {
    it.each(['1a2b3c', 'ABCDEF'])('saves a hex colour: %s', async pfpColor => {
        expect((await save({ newSettings: { pfpID: 'bear', pfpColor } })).status).toBe(200);

        expect(await settingsOnDashboard()).toEqual({ pfpID: 'bear', pfpColor });
    });

    it.each<[string, unknown]>([
        ['a colour with CSS after it', { pfpID: 'bear', pfpColor: 'ff0000; position: fixed' }],
        ['a colour with a leading #', { pfpID: 'bear', pfpColor: '#ff0000' }],
        ['a colour that is not text', { pfpID: 'bear', pfpColor: 123456 }],
        ['no colour', { pfpID: 'bear' }],
        ['a picture that is not text', { pfpID: { $ne: null }, pfpColor: 'ff0000' }],
        ['null', null],
        ['nothing', undefined],
    ])('refuses %s and keeps the stored settings', async (_, newSettings) => {
        expect((await save({ newSettings })).status).toBe(400);

        expect(await settingsOnDashboard()).toEqual(STORED);
    });

    it('saves only the picture and the colour', async () => {
        await save({ newSettings: { pfpID: 'bear', pfpColor: 'ff0000', extra: 'x' } });

        expect(await settingsOnDashboard()).toEqual({ pfpID: 'bear', pfpColor: 'ff0000' });
    });

    it('accepts the settings a new User starts with', async () => {
        const newUserID = await createUser({ username: 'new', hashedPassword: 'hashed', isAdmin: false });

        expect((await save({ newSettings: await settingsOnDashboard(newUserID) }, newUserID)).status).toBe(200);
    });
});
