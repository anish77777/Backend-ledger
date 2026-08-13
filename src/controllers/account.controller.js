import accountModel from "../models/account.model.js";


const createAccount = async (req, res) => {
    try {
        const user = req.user;
        const { status, currency } = req.body;

        console.log(user);
        console.log(status);
        console.log(currency);

        const account = await accountModel.create({ user, status, currency });

        return res.status(201).json({
            success: true,
            data: account,
        });
    } catch (error) {
        console.error("Error creating account:", error.message);
        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
};

export { createAccount };
