import express from 'express';
import { torchlitClient } from '../util/torchlitClient';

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

export default router;
