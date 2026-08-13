import express from "express";
import {createTransaction} from "../controllers/transaction.controller.js";
import authMiddleware from "../middlewares/auth.middleware.js";
import accountOwnerMiddleware from "../middlewares/accountOwner.middleware.js";

const transactionRouter = express.Router();
// Post /api/transaction
// Create a new transaction
transactionRouter.post("/",authMiddleware,accountOwnerMiddleware,createTransaction);

export default transactionRouter;