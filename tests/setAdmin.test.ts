import request from 'supertest';
import { ObjectId } from 'mongodb';
import { buildApp, insertUser, makeToken, useTestDB } from './helpers';

useTestDB();

const app = buildApp();

describe('PUT /api/admin/users/:id/admin', () => {
    let adminID: ObjectId;
    let playerID: ObjectId;
    let adminToken: string;
    let playerToken: string;

    beforeEach(async () => {
        adminID = await insertUser('EvasiveJsin', { isAdmin: true });
        playerID = await insertUser('player', { isAdmin: false });
        adminToken = makeToken(adminID, 'EvasiveJsin');
        playerToken = makeToken(playerID, 'player');
    });

    const setAdmin = (id: ObjectId | string, body: object, token = adminToken) =>
        request(app).put(`/api/admin/users/${id}/admin`)
            .set('Authorization', `Bearer ${token}`)
            .send(body);

    const listUsers = (token: string) => request(app).get('/api/admin/users').set('Authorization', `Bearer ${token}`);

    it('promotes a User to Admin', async () => {
        expect((await listUsers(playerToken)).status).toBe(403);

        expect((await setAdmin(playerID, { isAdmin: true })).status).toBe(204);

        const list = await listUsers(playerToken);
        expect(list.status).toBe(200);
        expect(list.body.users).toEqual(expect.arrayContaining([
            expect.objectContaining({ username: 'player', isAdmin: true }),
        ]));
    });

    it('revokes Admin rights, taking effect on the next request', async () => {
        const otherAdminID = await insertUser('OtherAdmin', { isAdmin: true });
        const otherToken = makeToken(otherAdminID, 'OtherAdmin');
        expect((await listUsers(otherToken)).status).toBe(200);

        expect((await setAdmin(otherAdminID, { isAdmin: false })).status).toBe(204);

        expect((await listUsers(otherToken)).status).toBe(403);
        expect((await setAdmin(playerID, { isAdmin: true }, otherToken)).status).toBe(403);
    });

    it('refuses to let an Admin revoke their own rights', async () => {
        const res = await setAdmin(adminID, { isAdmin: false });

        expect(res.status).toBe(400);
        expect(res.text).toBe("You can't change your own admin rights.");
        expect((await listUsers(adminToken)).status).toBe(200);
    });

    it('rejects a non-admin User', async () => {
        expect((await setAdmin(playerID, { isAdmin: true }, playerToken)).status).toBe(403);
        expect((await listUsers(playerToken)).status).toBe(403);
    });

    it('returns 400 for a bad id', async () => {
        expect((await setAdmin('not-an-id', { isAdmin: true })).status).toBe(400);
    });

    it.each([
        ['missing', {}],
        ['a string', { isAdmin: 'true' }],
    ])('returns 400 and changes nothing when isAdmin is %s', async (_, body) => {
        const res = await setAdmin(playerID, body);

        expect(res.status).toBe(400);
        expect(res.text).toBe('isAdmin must be true or false');
        expect((await listUsers(playerToken)).status).toBe(403);
    });

    it('returns 404 for an unknown User', async () => {
        expect((await setAdmin(new ObjectId(), { isAdmin: true })).status).toBe(404);
    });
});
