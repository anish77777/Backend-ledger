import mongoose from "mongoose";
import ledgerModel from "./ledger.model.js";


// one user can have multiple accounts, for example one for INR and one for USD
const accountSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: [true, "User ID is required"],
    },
    status: {
        type: String,
        enum: {
            values: ["Active", "Closed", "Frozen"],
            message: "{VALUE} is not a valid status"
        },
        default: "Active",
    },
    currency: {
        type: String,
        required: [true, "Currency is required"],
        default: "INR",
    },
}, { timestamps: true });

// index to implement fast searching that uses binary search algorithm
accountSchema.index({ user: 1, status: 1 });

// method to get account balance
accountSchema.methods.getBalance = async function () {
    const balanceData = await ledgerModel.aggregate([
        { $match: { account: this._id } },
        {$group:{_id:null,
            totalDebit:{ $sum: {
                $cond:[
                    { $eq: ["$type", "DEBIT"] },
                    "$amount",
                    0
                ]
            } },
            totalCredit:{ $sum: {
                $cond:[
                    { $eq: ["$type", "CREDIT"] },
                    "$amount",
                    0
                ]
            } }
        }
        },
        {$project:{
            balance:{$subtract:["$totalCredit","$totalDebit"]},
            _id:0
        }
        // project is used to shape the output of the aggregation
        // it is used to select the fields to be included in the output
        // the first stage takes the documents from the ledger collection
        // the second stage groups the documents by account and calculates the sum of the debit and credit amounts
        // the third stage projects the balance of the account
        
    }
    ]);
    // if balanceData is empty return 0 like for new account it will return 0
    if(balanceData.length === 0){
        return 0;
    }
    // 
    //aggregation pipeline is used to calculate the balance of an account
    // $match is used to match the documents with the given condition
    // $group is used to group the documents with the given condition
    // $sum is used to calculate the sum of the given condition
    // _id: "$account" is used to group the documents with the given condition
    // balance: { $sum: "$amount" } is used to calculate the sum of the given condition
    // aggregate method is used to perform aggregation operation on the documents in the collection

    
    return balanceData[0].balance;
}


const accountModel = mongoose.model("Account", accountSchema);

export default accountModel;
