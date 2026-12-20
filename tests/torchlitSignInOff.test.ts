import request from 'supertest';
import { buildApp, useTestDB } from './helpers';

// Before imports run their first torchlitClient(): this file has no Torchlit configured.
process.env.TORCHLIT_CLIENT_ID = '';
process.env.TORCHLIT_CLIENT_SECRET = '';
process.env.TORCHLIT_REDIRECT_URIS = '';

useTestDB();

describe('Torchlit Sign-in, when no Torchlit client is configured', () => {
    it.each([
        ['GET', '/api/auth/authorize?response_type=code&client_id=torchlit'],
        ['POST', '/api/auth/token'],
        ['POST', '/api/auth/revoke'],
    ])('%s %s is not found', async (method, path) => {
        const app = buildApp();
        const res = method === 'GET' ? await request(app).get(path) : await request(app).post(path).type('form').send({ client_id: 'torchlit' });

        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: 'not_found' });
    });
});
