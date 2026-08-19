import mongoose from "mongoose";
import bcrypt from "bcryptjs";

const userSchema = new mongoose.Schema({
    email: {
        type: String,
        required: [true, "Email is required"],
        unique: true,
        match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Please enter a valid email"],
        // match is used to validate the email address
        lowercase: true,
        // lowercase: true means the email will be converted to lowercase before storing it in the database
        trim: true,
        // trim: true means the email will be trimmed of whitespace before storing it in the database

    },

    name: {
        type: String,
        required: [true, "Name is required"],
    },
  
    password: {
        type: String,
        required: [true, "Password is required"],
        minLength: [6, "Password must be at least 6 characters long"],
        select: false,
        // select: false means password will not be returned by default when querying the database
        // for security purposes
    },
    isSystemUser: {
        type: Boolean,
        default: false,
        immutable:true,
        select: false,
    },
    
}, {timestamps: true,});
// timestamp: true means the createdAt and updatedAt fields will be automatically added to the database
// timestamps are not needed for now but can be added later if needed


// middleware before saving password will be hashed
userSchema.pre("save", async function () {
    if (!this.isModified("password")) {
        return 
    }

    this.password = await bcrypt.hash(this.password, 10);
    
})
// if user is updated password will be hashed otherwise not
userSchema.methods.comparePassword = async function(password) {
    return await bcrypt.compare(password, this.password);
}
// comparePassword is used to compare the entered password with the hashed password

const userModel = mongoose.model("User", userSchema);

export default userModel;