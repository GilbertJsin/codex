import express from 'express';
import verifyToken from "../middleware/auth";
import verifyAdmin from '../middleware/adminAuth';
import ListUsersController from '../controllers/Routes/AdminAuth/ListUsersController';
import ResetUserPasswordController from '../controllers/Routes/AdminAuth/ResetUserPasswordController';

const router = express.Router();

router.get("/api/admin/users", verifyToken, verifyAdmin, async (req, res) => {
    await new ListUsersController(req, res).handleRequest();
});

router.post("/api/admin/users/:id/reset-password", verifyToken, verifyAdmin, async (req, res) => {
    await new ResetUserPasswordController(req, res).handleRequest();
});

export default router;
