import { Router } from "express";
import { createAccount, getUserAccountsController, getAccountBalanceController } from "../controllers/account.controller.js";
import { authenticateUser } from "../middleware/authmiddleware.js";

const router = Router();



router.post("/", authenticateUser, createAccount);

/**GET User All Accounts */
router.get("/", authenticateUser, getUserAccountsController);

// Get Account Balance :accountId
// GET http://localhost:3000/api/account/balance/:accountId
router.get("/balance/:accountId", authenticateUser, getAccountBalanceController);



export default router;

