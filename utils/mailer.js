
import nodemailer from "nodemailer";

let transporter;

const getTransporter = () => {
    const {
        MAIL_HOST = "smtp.gmail.com",
        MAIL_PORT = "465",
        MAIL_SECURE = "true",
        MAIL_USER,
        MAIL_PASS,
    } = process.env;

    if (!MAIL_USER?.trim() || !MAIL_PASS?.trim()) {
        throw new Error(
            "Email configuration missing: MAIL_USER or MAIL_PASS."
        );
    }

    if (!transporter) {
        transporter = nodemailer.createTransport({
            host: MAIL_HOST,
            port: Number(MAIL_PORT),
            secure: MAIL_SECURE.toLowerCase() === "true",
            auth: {
                user: MAIL_USER,
                pass: MAIL_PASS,
            },
        });
    }

    return transporter;
};

export const sendMail = async ({ to, subject, text, html }) => {
    if (!to?.trim()) {
        throw new Error("Email recipient is missing.");
    }

    const mailer = getTransporter();

    return mailer.sendMail({
        from: `"A2E Immobilier" <${process.env.MAIL_USER}>`,
        to,
        subject,
        text,
        ...(html ? { html } : {}),
    });
};

export const verifyMailer = async () => {
    await getTransporter().verify();
    return true;
};
