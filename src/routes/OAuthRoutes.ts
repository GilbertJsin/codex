import express from 'express';
import { torchlitClient } from '../util/torchlitClient';
import AuthorizeController from '../controllers/Routes/OAuth/AuthorizeController';
import TokenController from '../controllers/Routes/OAuth/TokenController';
import RevokeController from '../controllers/Routes/OAuth/RevokeController';
import { clientAuthLimiter } from '../middleware/apiLimiter';

// Torchlit Sign-in's OAuth endpoints (docs/adr/0003). Off, as if they didn't exist, when no Torchlit client is configured.
const OAUTH_ENDPOINTS = ['/api/auth/authorize', '/api/auth/token', '/api/auth/revoke'];

const router = express.Router();

router.use(OAUTH_ENDPOINTS, (req, res, next) => {
    if (torchlitClient() === null) {
        res.status(404).json({ error: 'not_found' });
        return;
    }
    next();
});

router.get('/api/auth/authorize', async (req, res) => {
    await new AuthorizeController(req, res).handleRequest();
});

router.post('/api/auth/token', clientAuthLimiter, async (req, res) => {
    await new TokenController(req, res).handleRequest();
});

router.post('/api/auth/revoke', clientAuthLimiter, async (req, res) => {
    await new RevokeController(req, res).handleRequest();
});

export default router;
