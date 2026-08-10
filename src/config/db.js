import mongoose from "mongoose";




const connectToDB = async () => {
        await mongoose.connect(process.env.MONGO_URI).then(() => {
            console.log("MongoDB Connected");
        }).catch((error) => {
            console.error("Error: MongoDB not connected", error.message);
            process.exit(1);
        //    process.exit(1); here is just for my sake of knowledge it is not needed
        //    process is a Node.js global variable that provides information about and control over the current Node.js process
        //    exit() is a method of process that terminates the process
        //    1 is the exit code, which is used to indicate the status of the process
        //    0 is the exit code for a successful termination
        });
 
};
export default connectToDB;