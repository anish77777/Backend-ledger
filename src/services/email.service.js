import nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
        type: "OAuth2",
        user: process.env.GMAIL_USER,
        clientId: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        refreshToken: process.env.GOOGLE_REFRESH_TOKEN,
    },
});

transporter
    .verify()
    .then(() => {
        console.log("Gmail transporter verified");
    })
    .catch((error) => {
        console.error("Gmail transporter verification failed:", error.message);
    });

const sendEmail = async ({ to, subject, text, html }) => {
    const info = await transporter.sendMail({
        from:
            process.env.GMAIL_FROM ||
            `Backend Ledger <${process.env.GMAIL_USER}>`,
        to,
        subject,
        text,
        html,
    });

    console.log("Email sent successfully:", info.messageId);
    return info;
};

const sendRegistrationEmail = async (userEmail, name) => {
    const subject = "Welcome to Backend Ledger";
    const text = `Hello ${name},\n\nWelcome to Backend Ledger!\n\nThank you for registering with us.\n\nRegards,\nBackend Ledger Team`;
    const html = `
        <h1>Welcome to Backend Ledger</h1>
        <p>Hello ${name},</p>
        <p>Welcome to Backend Ledger!</p>
        <p>Thank you for registering with us.</p>
        <p>Regards,<br>Backend Ledger Team</p>
    `;

    return sendEmail({ to: userEmail, subject, text, html });
};

async function sendTransactionEmail(userEmail, name,amount,toAccount) {
    const subject = `Backend Ledger - Transaction : ${amount}`;
    const text = `Hello ${name},\n\nYour transaction has been  from your account.\n\nRegards,\nBackend Ledger Team`;
    const html = `
        <h1>Backend Ledger</h1>
        <p>Hello ${name},</p>
        <p>Your transaction has been  from your account. Amount:${amount} to ${toAccount}</p>
        <p>Regards,<br>Backend Ledger Team</p>
    `;

    return sendEmail({ to: userEmail, subject, text, html });
}
async function sendTransactionFailureEmail(userEmail, name,toAccount, amount,) {
    const subject = `Backend Ledger - Transaction  : ${amount} Failed`;
    const text = `Hello ${name},\n\nYour transaction has been  from your account. Amount:${amount} to ${toAccount} has been failed. Try again later.\n\nRegards,\nBackend Ledger Team`;
    const html = `
        <h1>Backend Ledger</h1>
        <p>Hello ${name},</p>
        <p>Your transaction has been  from your account. Amount:${amount} to ${toAccount} has been failed. Try again later.</p>
        <p>Regards,<br>Backend Ledger Team</p>
    `;

    return sendEmail({ to: userEmail, subject, text, html });
}
export default { sendEmail, sendRegistrationEmail, sendTransactionEmail, sendTransactionFailureEmail };
