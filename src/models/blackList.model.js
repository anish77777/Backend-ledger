import mongoose from "mongoose";

const tokenBlackListSchema = new mongoose.Schema({
  token: {
    type: String,
    required: true,
  },
  blackListedAt: {
    type: Date,
    default: Date.now,
  },
});

// expire or ttl of 24 hours
tokenBlackListSchema.index({ blackListedAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });


const tokenBlackListModel = mongoose.model("tokenBlackList", tokenBlackListSchema);
export default tokenBlackListModel;