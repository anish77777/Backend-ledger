import express from "express";
import cookieParser from "cookie-parser";
import authRoutes from "./routes/auth.routes.js";
import accountRoutes from "./routes/account.routes.js";
import transactionRoutes from "./routes/transaction.routes.js";
const app = express();

app.use(express.json());
app.use(cookieParser());

// authentication routes
app.use("/api/auth", authRoutes);

// account routes
app.use("/api/account", accountRoutes);

// transaction routes
app.use("/api/transaction", transactionRoutes);

export default app;
