import mongoose from "mongoose";
import transactionModel from "../models/transaction.model.js";
import ledgerModel from "../models/ledger.model.js";
import {
  sendTransactionEmail,
  sendTransactionFailureEmail,
} from "../services/email.service.js";
import accountModel from "../models/account.model.js";

// CReate a new transaction (TRANSFER)
// ten step transaction process
// Step 1: validate request
// Step 2: idempotency check (check if transaction already exists)
// Step 3: check account status
// step 4 sender balance from ledger
// step 5 check sufficient balance from ledger table    (query on the fly)
// create transaction doc with status pending

// inside db transaction
// step 6 update balance of sender from fromAccount
// that is debit ledger entry
// step 7 update balance of receiver to toAccount
// thius is credit ledger entry
// step 8 mark transaction status completed
// step 9 commit mongodb session
// step 10 send email or notification

const createTransaction = async (req, res) => {
  // step 1 : validate request
  const { fromAccount, toAccount, amount, idempotencyKey } = req.body;
  if (!fromAccount || !toAccount || !amount || !idempotencyKey) {
    res.status(400).json({ message: "All fields are required" });
    return;
  }
  // if account id doesn't belongs to user
  const fromUserAccountDoc = await accountModel.findOne({ _id: fromAccount });
  const toUserAccountDoc = await accountModel.findOne({ _id: toAccount });
  if (!fromUserAccountDoc || !toUserAccountDoc) {
    res.status(404).json({ message: "Account not found" });
    return;
  }

  // Step 2 : idempotency check (check if transaction already exists)

  const isTransactionAlreadyExists = await transactionModel.findOne({
    idempotencyKey: idempotencyKey,
  });
  if (isTransactionAlreadyExists) {
    if (isTransactionAlreadyExists.status === "COMPLETED") {
      res.status(400).json({ message: "Transaction already completed" });
      return;
    }
    if (isTransactionAlreadyExists.status === "FAILED") {
      res.status(400).json({ message: "Transaction already failed" });
      return;
    }
    if (isTransactionAlreadyExists.status === "PENDING") {
      res.status(400).json({ message: "Transaction already pending" });
      return;
    }
    if (isTransactionAlreadyExists.status === "REVERSED") {
      res.status(400).json({ message: "Transaction already reversed" });
      return;
    }
  }

  // Step 3: check account status
  if (
    fromUserAccountDoc.status !== "Active" ||
    toUserAccountDoc.status !== "Active"
  ) {
    res.status(400).json({ message: "Account is not active" });
    return;
  }

  // step 4 derive sender balance from ledger
  // accountSchema.methods in account model for this.
  const senderBalance = await fromUserAccountDoc.getBalance();
  // const toBalance = await toUserAccountDoc.getBalance();

  // const senderLedgerBalance = await ledgerModel.aggregate([
  //     {$match:{account:fromAccount}},
  // // first layer
  //     {$group:{_id:"$account",balance:{$sum:"$amount"}}}

  //second layer
  // {
  //    $project:{account:"$_id",balance:1,_id:0}
  // }
  //     ]);

  // step 5 check sufficient balance from ledger table    (query on the fly)
  if (senderBalance < amount) {
    res
      .status(400)
      .json({
        message: `Insufficient balance for currency ${fromUserAccountDoc.currency}, available balance is ${senderBalance}`,
      });
    return;
  }
  // create transaction doc with status pending
  // Create a session so the transaction document, sender Debit, receiver
  // Credit, and status update can commit or roll back as one atomic unit.
  // A MongoDB transaction is not cheaper than locking; it adds overhead overhead extra cost work
  // and uses MongoDB's concurrency control internally. The same session
  // same session mean the transactions that happen inside the session will be treated as a single unit
  // this session must be passed to every database write (not just one)
  // separate concurrency control is still needed to prevent simultaneous overspending by one sender (i e multiple write)
  const session = await mongoose.startSession();
  let transaction;

  try {
    session.startTransaction();

    transaction = new transactionModel({
      fromAccount: fromUserAccountDoc._id,
      toAccount: toUserAccountDoc._id,
      amount,
      idempotencyKey,
      status: "PENDING",
    });

    // Save the PENDING transaction first so ledger entries can reference its _id.
    await transaction.save({ session });

    // step 6 update balance of sender from fromAccount
    // that is debit ledger entry
    await ledgerModel.create([{
      account: fromUserAccountDoc._id,
      transaction: transaction._id,
      amount,
      type: "DEBIT",
    }], { session });

    // step 7 update balance of receiver to toAccount
    // this is credit ledger entry
    await ledgerModel.create([{
      account: toUserAccountDoc._id,
      transaction: transaction._id,
      amount,
      type: "CREDIT",
    }], { session });

    // step 8 mark transaction status completed
    transaction.status = "COMPLETED";
    await transaction.save({ session });

    // step 9 commit mongodb session
    await session.commitTransaction();
  } catch (error) {
    if (session.inTransaction()) {
      await session.abortTransaction();
    }

    return res.status(500).json({
      message: "Transaction failed",
      error: error.message,
    });
  } finally {
    await session.endSession();
  }

  // step 10 send email or notification after the DB transaction is finished.
  // Email failure must not abort an already committed money transfer.
  try {
    await sendTransactionEmail(
      req.user.email,
      req.user.name,
      amount,
      toUserAccountDoc._id,
    );
  } catch (error) {
    console.error("Transaction email failed:", error.message);
  }

  return res.status(200).json({
    message: "Transaction completed successfully",
    transaction,
  });
};


// Only an authenticated system user can create an initial-funding transaction.
// Funds move from the system user's account to the requested destination account.

async function createInitialFundingTransaction(req, res) {
 const {toAccount,amount,idempotencyKey} = req.body;
 // validate request
 if (!toAccount || !amount || !idempotencyKey) {
    res.status(400).json({ message: "All fields are required" });
    return;
 }    

 const toUserAccountDoc = await accountModel.findOne({ _id: toAccount });
 if (!toUserAccountDoc) {
    res.status(404).json({ message: "Account not found" });
    return;
 }
// The authenticated system user authorizes the operation. The destination
// currency determines which of that system user's accounts funds it.
 const systemAccountDoc = await accountModel.findOne({
    user: req.user._id,
    currency: toUserAccountDoc.currency,
    status: "Active",
 });
 if (!systemAccountDoc) {
    res.status(404).json({
      message: `Active system account not found for ${toUserAccountDoc.currency}`,
    });
    return;
 }

 const session = await mongoose.startSession();

 try {
    session.startTransaction();

    const transaction = new transactionModel({
      fromAccount: systemAccountDoc._id,
      toAccount: toUserAccountDoc._id,
      amount,
      idempotencyKey,
      status: "PENDING",
    });

    // Save the PENDING transaction in the same MongoDB session before its
    // _id is referenced by the ledger entries.
    await transaction.save({ session });

    await ledgerModel.create([{
      account: systemAccountDoc._id,
      transaction: transaction._id,
      amount,
      type: "DEBIT",
    }], { session });

    await ledgerModel.create([{
      account: toUserAccountDoc._id,
      transaction: transaction._id,
      amount,
      type: "CREDIT",
    }], { session });

    transaction.status = "COMPLETED";
    await transaction.save({ session });
    await session.commitTransaction();

    return res.status(200).json({
      message: "Transaction completed successfully",
      transaction,
    });
 } catch (error) {
    await session.abortTransaction();

    return res.status(500).json({
      message: "Initial funding transaction failed",
      error: error.message,
    });
 } finally {
    await session.endSession();
 }
 


 
}   
export {
  createTransaction,
  createInitialFundingTransaction
}