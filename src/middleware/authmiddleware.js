import User from "../models/user.model.js";
import jwt from "jsonwebtoken";


async function authenticateUser(req, res, next){
    const token = req.cookies.token;
    if(!token){
        return res.status(401).json({
            success: false,
            message: "Unauthorized",
        });
    }
    const decodedToken = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decodedToken._id);
    if(!user){
        return res.status(401).json({
            success: false,
            message: "Unauthorized",
        });
    }
    req.user = user;
    next();
}

export { authenticateUser };