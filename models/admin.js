
import mongoose from "mongoose";

const adminSchema = new mongoose.Schema(
    {
        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        },

        passwordHash: {
            type: String,
            required: true,
        },

        role: {
            type: String,
            default: "admin",
        },

        // Password protection
        failedLoginAttempts: {
            type: Number,
            default: 0,
            select: false,
        },

        lockUntil: {
            type: Date,
            default: null,
            select: false,
        },

        // OTP protection
        otpHash: {
            type: String,
            select: false,
        },

        otpExpiresAt: {
            type: Date,
            select: false,
        },

        otpAttempts: {
            type: Number,
            default: 0,
            select: false,
        },

        otpLastSentAt: {
            type: Date,
            select: false,
        },
    },
    {
        timestamps: true,
    }
);

const Admin = mongoose.model("Admin", adminSchema);

export default Admin;
