import mongoose from "mongoose";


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


const accountModel = mongoose.model("Account", accountSchema);

export default accountModel;
