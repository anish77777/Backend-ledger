import express from "express";
import {
    userRegisterController,
    userLoginController,
    userLogoutController,
} from "../controllers/auth.controller.js";
const router = express.Router();

// Post /api/auth/register
router.post("/register", userRegisterController);
// Post /api/auth/login
router.post("/login", userLoginController);
// Post /api/auth/logout
router.post("/logout", userLogoutController);



export default router;