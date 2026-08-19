import mongoose from "mongoose";

const transactionSchema = new mongoose.Schema({
    fromAccount:{
        type: mongoose.Schema.Types.ObjectId,
        ref: "Account",
        required: [true, "From account is required"],
        index: true
    },
    toAccount:{
        type: mongoose.Schema.Types.ObjectId,
        ref: "Account",
        required: [true, "To account is required"],
        index: true
    },
    status: {
        type: String,
        enum: {
            values: ["PENDING", "COMPLETED", "FAILED","REVERSED"],
            message: "{VALUE} is not a valid status"
        },
        default: "PENDING",
    },
    amount:{
        type: Number,
        required: [true, "Amount is required"],
    },
    idempotencyKey:{
        type: String,
        required: [true, "Idempotency key is required"],
        index: true,
        unique: true
    },
  
   
    
},{timestamps: true})

const transactionModel = mongoose.model("transaction", transactionSchema);

export default transactionModel
