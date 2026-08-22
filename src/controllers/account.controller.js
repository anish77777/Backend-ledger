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

async function getUserAccountsController(req,res){
    const accounts = await accountModel.find({user: req.user._id});
    res.status(200).json({
        message: "User accounts fetched successfully",
        data: accounts,
    });
}

async function getAccountBalanceController(req,res){
    const accountId = req.params.accountId;
    // we cant get by only Id, we need to match user also
    // _id:accountId is just for name matching (not authentication)
    // req.user is coming from authenticateUser middleware
    // we cant allow other to see personal balance, so we match user _id
    const account = await accountModel.findOne({_id:accountId,
        user:req.user._id});
    if(!account){
        return res.status(403).json({
            message: "Unauthorized to access this account",
        });
    }
    const balance = await account.getBalance();
    res.status(200).json({
        account:account,
        message: "Account balance fetched successfully",
        balance: balance,
    });
}

export { createAccount,getUserAccountsController,getAccountBalanceController };
