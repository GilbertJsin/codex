import bcrypt from 'bcrypt';
import { spawnSync } from 'child_process';
import path from 'path';
import request from 'supertest';
import { ObjectId } from 'mongodb';
import { resetPassword } from '../src/services/passwordReset';
import { buildApp, insertUser, useTestDB } from './helpers';

useTestDB();

const PASSWORD = 'hunter22';
const TEMPORARY = 'temporary-pass';
const app = buildApp();

const signInWith = (password: string) => request(app).post('/api/auth/signin')
    .set('User-Agent', 'jest-device')
    .send({ username: 'player', password, salt: '' });

const cookieFrom = (res: request.Response) =>
    (res.headers['set-cookie'] as unknown as string[]).find(c => c.startsWith('_refresh_token='))!.split(';')[0];

const refresh = (cookie: string) => request(app).post('/api/auth/refresh-token').set('Cookie', cookie);

describe('resetPassword', () => {
    let playerID: ObjectId;

    beforeEach(async () => {
        playerID = await insertUser('player', { password: await bcrypt.hash(PASSWORD, 4) });
    });

    it('lets the User sign in with the Temporary Password, and only to make a Password Change', async () => {
        expect(await resetPassword(playerID, TEMPORARY)).toBe(true);

        const res = await signInWith(TEMPORARY);
        expect(res.status).toBe(200);
        expect(res.body.mustChangePassword).toBe(true);
        expect((await signInWith(PASSWORD)).status).toBe(403);
    });

    it('ends every Session the User had, so none of them can refresh', async () => {
        const sessions = await Promise.all([signInWith(PASSWORD), signInWith(PASSWORD)]);

        await resetPassword(playerID, TEMPORARY);

        for (const session of sessions) {
            expect((await refresh(cookieFrom(session))).status).toBe(401);
        }
    });

    it('reports an unknown User and changes nobody', async () => {
        const session = await signInWith(PASSWORD);

        expect(await resetPassword(new ObjectId(), TEMPORARY)).toBe(false);

        expect((await signInWith(PASSWORD)).status).toBe(200);
        expect((await refresh(cookieFrom(session))).status).toBe(200);
    });
});

// `yarn reset-password`, run as Codex's host would run it: its own process, with the database's MONGO_URL in its environment.
describe('yarn reset-password', () => {
    const run = (...args: string[]) => spawnSync(process.execPath, [require.resolve('ts-node/dist/bin'), '--transpile-only', 'src/bin/resetPassword.ts', ...args], {
        cwd: path.join(__dirname, '..'),
        env: process.env,
        encoding: 'utf8',
        timeout: 30000,
        killSignal: 'SIGKILL',
    });

    beforeEach(async () => {
        await insertUser('Player', { password: await bcrypt.hash(PASSWORD, 4), isAdmin: true });
    });

    it('prints a Temporary Password that signs in, but only to make a Password Change', async () => {
        const result = run('player');

        expect(result.status).toBe(0);
        const temporary = result.stdout.match(/^Temporary Password: (\S+)$/m)?.[1];
        expect(temporary).toBeDefined();
        const res = await signInWith(temporary!);
        expect(res.status).toBe(200);
        expect(res.body.mustChangePassword).toBe(true);
        expect((await signInWith(PASSWORD)).status).toBe(403);
        expect(result.stdout).toMatch(/when their access token expires/);
    }, 35000);

    it('stops with an error for an unknown username, and changes nobody', async () => {
        const session = await signInWith(PASSWORD);

        const result = run('nobody');

        expect(result.status).toBe(1);
        expect(result.stderr).toMatch(/no User is named 'nobody'/);
        expect(result.stdout).not.toMatch(/Temporary Password/);
        expect((await signInWith(PASSWORD)).status).toBe(200);
        expect((await refresh(cookieFrom(session))).status).toBe(200);
    }, 35000);
});
