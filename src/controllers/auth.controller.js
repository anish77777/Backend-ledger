import userModel from "../models/user.model.js";
import tokenBlackListModel from "../models/blackList.model.js";
import jwt from "jsonwebtoken";
import {sendRegistrationEmail} from "../services/email.service.js";


//Register User Controller
const userRegisterController = async (req, res) => {
    try {
        const { name, email, password } = req.body;
        if (!name || !email || !password) {
            return res.status(400).json({
                message: "Please fill all the fields",
            });
        }
        const existingUser = await userModel.findOne({ email });
        if (existingUser) {
            return res.status(400).json({
                message: "This email is already registered",
            });
        }
        const user = await userModel.create({ name, email, password });
        const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "1d" });
        res.cookie("token", token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "strict",
            maxAge: 24 * 60 * 60 * 1000,
        });
        res.status(201).json({
            message: "User registered successfully",
            user:{
                _id: user._id,
                name: user.name,
                email: user.email,
                createdAt: user.createdAt,
                updatedAt: user.updatedAt,
            },
            token
        });
        // send registration email without blocking the response (fire and forget)
        sendRegistrationEmail(user.email, user.name).catch((error) => {
            console.error("Registration email failed:", error.message);
        });
    } catch (error) {
        res.status(500).json({
            message: "Error: Server error",
            error: error.message,
        });
    }
}

//Login User Controller
const userLoginController = async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({
                message: "Please fill all the fields",
            });
        }
        const user = await userModel.findOne({ email }).select("+password");
        if (!user) {
            return res.status(400).json({
                message: "This email is not registered",
            });
        }
        const isPasswordMatched = await user.comparePassword(password);
        if (!isPasswordMatched) {
            return res.status(400).json({
                message: "Invalid password",
            });
        }
        const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "1d" });
        res.cookie("token", token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "strict",
            maxAge: 24 * 60 * 60 * 1000,
        });
        res.status(200).json({
            message: "User logged in successfully",
            user:{
                _id: user._id,
                name: user.name,
                email: user.email,
                createdAt: user.createdAt,
                updatedAt: user.updatedAt,
            },
            token
        });
    } catch (error) {
        res.status(500).json({
            message: "Error: Server error",
            error: error.message,
        });
    }
}


//Logout User Controller
const userLogoutController = async (req, res) => {
    try {
        const token = req.cookies.token || req.headers.authorization?.split(" ")[1];
        if (!token) {
            return res.status(400).json({
                message: "No token found",
            });
        }
        // clearCookie() only removes the token from this browser/Postman cookie jar.
        // A JWT is stateless, so the same token can still be reused until it expires
        // if someone copied it into an Authorization header. Saving it in the
        // blacklist lets auth middleware reject the token server-side after logout.
        const blackListedToken = new tokenBlackListModel({
            token,
        });
        await blackListedToken.save();
        res.clearCookie("token");
        res.status(200).json({
            message: "User logged out successfully",
        });
    } catch (error) {
        res.status(500).json({
            message: "Error: Server error",
            error: error.message,
        });
    }
}


export {
    userRegisterController,
    userLoginController,
    userLogoutController,
};
