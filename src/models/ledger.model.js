import mongoose from "mongoose";

const ledgerSchema = new mongoose.Schema({
account:{
    type: mongoose.Schema.Types.ObjectId,
    ref: "Account",
    required: [true, "Account is required"],
    index: true,
    immutable:true
},
transaction:{
    type: mongoose.Schema.Types.ObjectId,
    ref: "transaction",
    required: [true, "Transaction is required"],
    index: true,
    immutable:true
},
amount:{
    type: Number,
    required: [true, "Amount is required"],
    immutable:true
},
type:{
    type: String,
    enum: {
        values: ["CREDIT", "DEBIT"],
        message: "{VALUE} is not a valid type"
    },
    required: [true, "Type is required"],
    immutable:true
},
},
    { timestamps: true }
);

// to make ledger single source of truth
ledgerSchema.index({ account: 1, transaction: 1 }, { unique: true });

function preventLedgerModification(){
    throw new Error("Ledger cannot be modified");
}

// since its immutable we dont need to prevent save also but just to be safe we are preventing it
ledgerSchema.pre("save", preventLedgerModification);
ledgerSchema.pre("update", preventLedgerModification);
ledgerSchema.pre("updateOne", preventLedgerModification);
ledgerSchema.pre("delete", preventLedgerModification);
ledgerSchema.pre("deleteMany", preventLedgerModification);
ledgerSchema.pre("findOneAndUpdate", preventLedgerModification);
ledgerSchema.pre("findByIdAndUpdate", preventLedgerModification);
ledgerSchema.pre("replaceOne", preventLedgerModification);
ledgerSchema.pre("replaceAll", preventLedgerModification);



const ledgerModel = mongoose.model("ledger", ledgerSchema);

export default ledgerModel;