import express from 'express';
import verifyToken from "../middleware/auth";
import verifyAdmin from '../middleware/adminAuth';
import CreateUserController from '../controllers/Routes/AdminAuth/CreateUserController';
import ListUsersController from '../controllers/Routes/AdminAuth/ListUsersController';
import ResetUserPasswordController from '../controllers/Routes/AdminAuth/ResetUserPasswordController';
import SetUserAdminController from '../controllers/Routes/AdminAuth/SetUserAdminController';

const router = express.Router();

router.get("/api/admin/users", verifyToken, verifyAdmin, async (req, res) => {
    await new ListUsersController(req, res).handleRequest();
});

router.post("/api/admin/users", verifyToken, verifyAdmin, async (req, res) => {
    await new CreateUserController(req, res).handleRequest();
});

router.post("/api/admin/users/:id/reset-password", verifyToken, verifyAdmin, async (req, res) => {
    await new ResetUserPasswordController(req, res).handleRequest();
});

router.put("/api/admin/users/:id/admin", verifyToken, verifyAdmin, async (req, res) => {
    await new SetUserAdminController(req, res).handleRequest();
});

export default router;
