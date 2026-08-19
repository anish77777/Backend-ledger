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
    if (isTransactionAlreadyExists.status === "Completed") {
      res.status(400).json({ message: "Transaction already completed" });
      return;
    }
    if (isTransactionAlreadyExists.status === "Failed") {
      res.status(400).json({ message: "Transaction already failed" });
      return;
    }
    if (isTransactionAlreadyExists.status === "Pending") {
      res.status(400).json({ message: "Transaction already pending" });
      return;
    }
    if (isTransactionAlreadyExists.status === "Reversed") {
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
  session.startTransaction();

  const transaction = new transactionModel(
    {
      fromAccount,
      toAccount,
      amount,
      idempotencyKey,
      status: "PENDING",
    },
    { session },
  );
  // Pass session to the transaction to link it with the session
  // we will also pass session to the ledger model save method to link it with the session

  // inside db transaction

  // step 6 update balance of sender from fromAccount
  // that is debit ledger entry
  const debitLedgerEntry = await ledgerModel.create([{
    account: fromAccount,
    transaction: transaction._id,
    amount: amount,
    type: "DEBIT",
  }],{session});
  // step 7 update balance of receiver to toAccount
  // thius is credit ledger entry
  const creditLedger = await ledgerModel.create([{
    account: toAccount,
    transaction: transaction._id,
    amount: amount,
    type: "CREDIT",
  }],{session});
  // step 8 mark transaction status completed
  transaction.status = "COMPLETED";
  await transaction.save({session});
  // step 9 commit mongodb session
  await session.commitTransaction();
  // step 10 send email or notification
  await sendTransactionEmail(
    req.user.email,
    req.user.name,
    amount,
    toUserAccountDoc.userEmail,
  );
//   req.user.email we receive that from middleware
  res.status(200).json({ message: "Transaction completed successfully"
    ,transaction

   });
};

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
// if any system account is deleted then it will not be found
// req.user.id from middleware, this id is for system account for system users
 const fromUserAccountDoc = await accountModel.findOne({ _id: req.user.id });
 if (!fromUserAccountDoc) {
    res.status(404).json({ message: "Account not found" });
    return;
 }

 const session = await mongoose.startSession();
 session.startTransaction();

 const transaction = new transactionModel({
    fromAccount:fromUserAccountDoc._id,
    toAccount:toUserAccountDoc._id,
    amount:amount,
    idempotencyKey:idempotencyKey,
    status:"PENDING",
 },
 {session}
 );
//  now we need to debit the system account
 const debitLedgerEntry = await ledgerModel.create([{
    account: fromUserAccountDoc._id,
    transaction: transaction._id,
    amount: amount,
    type: "DEBIT",
 }],
 {session}
 );
 // credit the user account
 const creditLedger = await ledgerModel.create([{
    account: toUserAccountDoc._id,
    transaction: transaction._id,
    amount: amount,
    type: "CREDIT",
 }],
 {session}
 );
 transaction.status = "COMPLETED";
 await transaction.save({session});
 await session.commitTransaction();
 res.status(200).json({ message: "Transaction completed successfully",transaction });
 


 
}   
export {
  createTransaction,
  createInitialFundingTransaction
}