import transactionModel from "../models/transaction.model";
import ledgerModel from "../models/ledger.model";
import { sendTransactionEmail, sendTransactionFailureEmail } from "../services/email.service";
import accountModel from "../models/account.model";


// CReate a new transaction (TRANSFER)
// ten step transaction process
// Step 1: validate request
// Step 2: idempotency check (check if transaction already exists)
// Step 3: check amount status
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

const createTransaction = async (req, res) =>{
    // step 1 : validate request
    const {fromAccount,toAccount,amount,idempotencyKey} = req.body;
    if (!fromAccount || !toAccount || !amount || !idempotencyKey) {
        res.status(400).json({message:"All fields are required"});
        return;
    }
    // if account id doesn't belongs to user
    const fromUserAccountDoc = await accountModel.findOne({_id:fromAccount});
    const toUserAccountDoc = await accountModel.findOne({_id:toAccount});
    if(!fromUserAccountDoc || !toUserAccountDoc){
        res.status(404).json({message:"Account not found"});
        return;
    }
    
    // Step 2 : idempotency check (check if transaction already exists)

    

    
    

    
}