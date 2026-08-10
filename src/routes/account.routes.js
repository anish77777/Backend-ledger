import { Router } from "express";
import { createAccount } from "../controllers/account.controller.js";
import { authenticateUser } from "../middleware/authmiddleware.js";
const router = Router();



router.post("/", authenticateUser, createAccount);



export default router;

