import express from 'express';
import path from 'path';
import verifyToken from '../middleware/auth';
import verifyTableOwner from '../middleware/tableOwnerAuth';
import mapUpload from '../middleware/mapUpload';
import GetTableController from '../controllers/Routes/OwnerAuth/GetTableController';
import GetMapsController from '../controllers/Routes/OwnerAuth/GetMapsController';
import GetMapFileController from '../controllers/Routes/NoAuth/GetMapFileController';
import UploadMapController from '../controllers/Routes/OwnerAuth/UploadMapController';
import UpdateMapController from '../controllers/Routes/OwnerAuth/UpdateMapController';
import DeleteMapController from '../controllers/Routes/OwnerAuth/DeleteMapController';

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

router.get('/api/table/:campaignID/maps', verifyToken, verifyTableOwner, async (req, res) => {
    await new GetMapsController(req, res).handleRequest();
});

// Nothing of the file is read before the Campaign Owner check.
router.post('/api/table/:campaignID/maps', verifyToken, verifyTableOwner, mapUpload, async (req, res) => {
    await new UploadMapController(req, res).handleRequest();
});

router.patch('/api/table/:campaignID/maps/:mapID', verifyToken, verifyTableOwner, async (req, res) => {
    await new UpdateMapController(req, res).handleRequest();
});

router.delete('/api/table/:campaignID/maps/:mapID', verifyToken, verifyTableOwner, async (req, res) => {
    await new DeleteMapController(req, res).handleRequest();
});

// No Authorization header here, as the browser asks for these from an <img> or a <video>: the link itself is signed (util/mapFileLink.ts).
router.get('/api/map-files/:token', async (req, res) => {
    await new GetMapFileController(req, res).handleRequest();
});

export default router;
