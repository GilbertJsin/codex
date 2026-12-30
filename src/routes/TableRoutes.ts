import express from 'express';
import path from 'path';
import verifyToken from '../middleware/auth';
import verifyTableOwner from '../middleware/tableOwnerAuth';
import GetTableController from '../controllers/Routes/OwnerAuth/GetTableController';

// The table screens' React front end (docs/adr/0004), built by `yarn build-table`.
const TABLE_BUILD = path.resolve('src/table/dist');

const router = express.Router();

// Vite puts a content hash in every asset's name, so a cached copy never goes stale.
router.use('/table/assets', express.static(path.join(TABLE_BUILD, 'assets'), { immutable: true, maxAge: '1y' }));

// The same page for anyone, with no Campaign data in it: the API below decides who sees any.
router.get(['/dm/:campaignID', '/tabletop/:campaignID'], (req, res) => {
    res.sendFile(path.join(TABLE_BUILD, 'index.html'));
});

router.get('/api/table/:campaignID', verifyToken, verifyTableOwner, async (req, res) => {
    await new GetTableController(req, res).handleRequest();
});

export default router;
