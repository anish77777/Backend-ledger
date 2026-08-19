import express from "express";
import { createTransaction } from "../controllers/transaction.controller.js";
import { authenticateUser } from "../middleware/authmiddleware.js";
import {authSystemUserMiddleware} from "../middleware/authmiddleware.js";
import {createInitialFundingTransaction} from "../controllers/transaction.controller.js";



const transactionRouter = express.Router();
// Post /api/transaction
// Create a new transaction
transactionRouter.post("/", authenticateUser, createTransaction);

// POST api/transactions/system/initial-funding
// Create a initial funding transaction
transactionRouter.post("/system/initial-funding", authSystemUserMiddleware, createInitialFundingTransaction);

//we need system user middleware also which only allow system users

export default transactionRouter;