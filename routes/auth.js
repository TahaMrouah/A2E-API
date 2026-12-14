
    import express from "express";
    import bcrypt from "bcryptjs";
    import jwt from "jsonwebtoken";
    import crypto from "crypto";
    import { rateLimit } from "express-rate-limit";

    import Admin from "../models/admin.js";
    import { sendMail } from "../utils/mailer.js";

    const router = express.Router();

    const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || "")
        .trim()
        .toLowerCase();

    const JWT_SECRET = process.env.JWT_SECRET;

    const OTP_EXPIRY_MS = 5 * 60 * 1000;
    const OTP_COOLDOWN_MS = 60 * 1000;
    const OTP_MAX_ATTEMPTS = 5;
    const MAX_FAILED_LOGIN_ATTEMPTS = 5;
    const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;
    const AUTH_COOKIE = "adminToken";
    const CHALLENGE_COOKIE = "adminOtpChallenge";

    const isProduction = process.env.NODE_ENV === "production";

    const cookieOptions = {
        httpOnly: true,
        secure: isProduction,
        sameSite: "lax",
        path: "/",
    };

    const clearOtp = async (adminId) => {
        await Admin.updateOne(
            { _id: adminId },
            {
                $unset: {
                    otpHash: 1,
                    otpExpiresAt: 1,
                    otpLastSentAt: 1,
                },
                $set: {
                    otpAttempts: 0,
                },
            }
        );
    };

    const hashOtp = (adminId, code) => {
        return crypto
            .createHmac("sha256", JWT_SECRET)
            .update(`${adminId}:${code}`)
            .digest("hex");
    };

    const generateOtp = () => {
        return crypto.randomInt(0, 1000000)
            .toString()
            .padStart(6, "0");
    };

    const createChallenge = (adminId) => {
        return jwt.sign(
            {
                id: adminId.toString(),
                purpose: "admin-otp",
            },
            JWT_SECRET,
            {
                expiresIn: "10m",
            }
        );
    };

    const getChallengeAdmin = async (req) => {
        const token = req.cookies?.[CHALLENGE_COOKIE];

        if (!token) {
            return null;
        }

        try {
            const decoded = jwt.verify(token, JWT_SECRET);

            if (decoded.purpose !== "admin-otp") {
                return null;
            }

            const admin = await Admin.findById(decoded.id)
                .select("+otpHash +otpExpiresAt +otpAttempts +otpLastSentAt");

            if (!admin || admin.role !== "admin") {
                return null;
            }

            if (admin.email !== ADMIN_EMAIL) {
                return null;
            }

            return admin;
        } catch {
            return null;
        }
    };

    const sendOtpEmail = async (email, code) => {
        await sendMail({
            to: email,
            subject: "Votre code de connexion - A2E Immobilier",

            text:
                `Votre code de vérification A2E Immobilier est : ${code}\n\n` +
                `Ce code expire dans 5 minutes.\n` +
                `Ne le communiquez à personne.`,

            html: `
                <div style="font-family:Arial,sans-serif;background:#f6f2ea;padding:35px;">
                    <div style="max-width:500px;margin:auto;background:#ffffff;padding:35px;border-radius:8px;">
                        <h2 style="color:#292620;">A2E IMMOBILIER</h2>

                        <p>Bonjour,</p>

                        <p>Voici votre code de vérification pour accéder à votre espace administration :</p>

                        <div style="font-size:32px;font-weight:bold;letter-spacing:8px;padding:20px;background:#f6f2ea;text-align:center;">
                            ${code}
                        </div>

                        <p>Ce code expire dans <strong>5 minutes</strong>.</p>

                        <p style="color:#777;font-size:13px;">
                            Si vous n'avez pas demandé ce code, ignorez cet e-mail.
                            Ne communiquez jamais ce code à quelqu'un.
                        </p>
                    </div>
                </div>
            `,
        });
    };

    // ========================================
    // RATE LIMITERS
    // ========================================

    const loginLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 5,
        standardHeaders: true,
        legacyHeaders: false,
        message: {
            message: "Trop de tentatives. Réessayez dans 15 minutes.",
        },
    });

    const otpLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 10,
        standardHeaders: true,
        legacyHeaders: false,
        message: {
            message: "Trop de tentatives de vérification. Réessayez plus tard.",
        },
    });

    // ========================================
    // LOGIN - PASSWORD CHECK + SEND OTP
    // ========================================

    router.post("/login", loginLimiter, async (req, res) => {
        try {
            if (!ADMIN_EMAIL || !JWT_SECRET) {
                console.error("ADMIN_EMAIL or JWT_SECRET is missing.");

                return res.status(500).json({
                    message: "Configuration serveur incomplète.",
                });
            }

            const email = String(req.body.email || "")
                .trim()
                .toLowerCase();

            const password = String(req.body.password || "");

            if (!email || !password) {
                return res.status(400).json({
                    message: "Adresse e-mail et mot de passe requis.",
                });
            }

            // Only the configured admin email is allowed.
            if (email !== ADMIN_EMAIL) {
                return res.status(401).json({
                    message: "Adresse e-mail ou mot de passe incorrect.",
                });
            }

            const admin = await Admin.findOne({
    email: ADMIN_EMAIL,
    role: "admin",
}).select("+otpLastSentAt +failedLoginAttempts +lockUntil");

            if (!admin) {
                return res.status(401).json({
                    message: "Adresse e-mail ou mot de passe incorrect.",
                });
            }
// ========================================
// ACCOUNT LOCKOUT CHECK
// ========================================

// Check whether the account is temporarily locked.
if (admin.lockUntil && admin.lockUntil.getTime() > Date.now()) {
    const remainingSeconds = Math.ceil(
        (admin.lockUntil.getTime() - Date.now()) / 1000
    );

    return res.status(423).json({
        message: "Compte temporairement bloqué après plusieurs tentatives incorrectes.",
        retryAfter: remainingSeconds,
    });
}

// Reset expired lockout.
if (admin.lockUntil && admin.lockUntil.getTime() <= Date.now()) {
    await Admin.updateOne(
        { _id: admin._id },
        {
            $set: {
                failedLoginAttempts: 0,
                lockUntil: null,
            },
        }
    );

    admin.failedLoginAttempts = 0;
    admin.lockUntil = null;
}
            const passwordCorrect = await bcrypt.compare(
                password,
                admin.passwordHash
            );

            if (!passwordCorrect) {
    // Atomically increment failed attempts in MongoDB.
    const updatedAdmin = await Admin.findOneAndUpdate(
        { _id: admin._id },
        [
            {
                $set: {
                    failedLoginAttempts: {
                        $add: [
                            { $ifNull: ["$failedLoginAttempts", 0] },
                            1,
                        ],
                    },
                },
            },
            {
                $set: {
                    lockUntil: {
                        $cond: [
                            {
                                $gte: [
                                    "$failedLoginAttempts",
                                    MAX_FAILED_LOGIN_ATTEMPTS,
                                ],
                            },
                            new Date(Date.now() + LOGIN_LOCKOUT_MS),
                            null,
                        ],
                    },
                },
            },
        ],
        { new: true }
    ).select("+failedLoginAttempts +lockUntil");

    if (
        updatedAdmin.failedLoginAttempts >=
        MAX_FAILED_LOGIN_ATTEMPTS
    ) {
        return res.status(423).json({
            message: "Trop de tentatives incorrectes. Compte bloqué pendant 15 minutes.",
            retryAfter: 15 * 60,
        });
    }

    return res.status(401).json({
        message: "Adresse e-mail ou mot de passe incorrect.",
        attemptsRemaining:
            MAX_FAILED_LOGIN_ATTEMPTS -
            updatedAdmin.failedLoginAttempts,
    });
}
await Admin.updateOne(
    { _id: admin._id },
    {
        $set: {
            failedLoginAttempts: 0,
            lockUntil: null,
        },
    }
);

            // Prevent repeated OTP emails.
            if (admin.otpLastSentAt) {
                const elapsed =
                    Date.now() - admin.otpLastSentAt.getTime();

                if (elapsed < OTP_COOLDOWN_MS) {
                    return res.status(429).json({
                        message: "Veuillez patienter avant de demander un nouveau code.",
                        retryAfter: Math.ceil(
                            (OTP_COOLDOWN_MS - elapsed) / 1000
                        ),
                    });
                }
            }

            const code = generateOtp();

            await Admin.updateOne(
                { _id: admin._id },
                {
                    $set: {
                        otpHash: hashOtp(admin._id, code),
                        otpExpiresAt: new Date(Date.now() + OTP_EXPIRY_MS),
                        otpAttempts: 0,
                        otpLastSentAt: new Date(),
                    },
                }
            );

            try {
                await sendOtpEmail(ADMIN_EMAIL, code);
            } catch (mailError) {
                await clearOtp(admin._id);

                console.error("OTP email error:", mailError.message);

                return res.status(503).json({
                    message: "Impossible d'envoyer le code. Vérifiez la configuration e-mail.",
                });
            }

            const challenge = createChallenge(admin._id);

            res.cookie(
                CHALLENGE_COOKIE,
                challenge,
                {
                    ...cookieOptions,
                    maxAge: 10 * 60 * 1000,
                }
            );

            return res.json({
                message: "Un code de vérification a été envoyé à votre adresse e-mail.",
                otpRequired: true,
                email: ADMIN_EMAIL,
            });

        } catch (error) {
            console.error("Login error:", error);

            return res.status(500).json({
                message: "Erreur serveur.",
            });
        }
    });

    // ========================================
    // RESEND OTP
    // ========================================

    router.post("/resend-otp", otpLimiter, async (req, res) => {
        try {
            const admin = await getChallengeAdmin(req);

            if (!admin) {
                res.clearCookie(CHALLENGE_COOKIE, cookieOptions);

                return res.status(401).json({
                    message: "Session de vérification expirée. Recommencez la connexion.",
                });
            }

            if (admin.otpLastSentAt) {
                const elapsed =
                    Date.now() - admin.otpLastSentAt.getTime();

                if (elapsed < OTP_COOLDOWN_MS) {
                    return res.status(429).json({
                        message: "Veuillez patienter avant de demander un nouveau code.",
                        retryAfter: Math.ceil(
                            (OTP_COOLDOWN_MS - elapsed) / 1000
                        ),
                    });
                }
            }

            const code = generateOtp();

            await Admin.updateOne(
                { _id: admin._id },
                {
                    $set: {
                        otpHash: hashOtp(admin._id, code),
                        otpExpiresAt: new Date(Date.now() + OTP_EXPIRY_MS),
                        otpAttempts: 0,
                        otpLastSentAt: new Date(),
                    },
                }
            );

            try {
                await sendOtpEmail(ADMIN_EMAIL, code);
            } catch (mailError) {
                await clearOtp(admin._id);

                console.error("OTP resend error:", mailError.message);

                return res.status(503).json({
                    message: "Impossible d'envoyer le nouveau code.",
                });
            }

            return res.json({
                message: "Un nouveau code a été envoyé.",
            });

        } catch (error) {
            console.error("Resend OTP error:", error);

            return res.status(500).json({
                message: "Erreur serveur.",
            });
        }
    });

    // ========================================
    // VERIFY OTP - CREATE AUTHENTICATED SESSION
    // ========================================

    router.post("/verify-otp", otpLimiter, async (req, res) => {
        try {
            const code = String(req.body.code || "").trim();

            if (!/^\d{6}$/.test(code)) {
                return res.status(400).json({
                    message: "Veuillez saisir un code à 6 chiffres.",
                });
            }

            const admin = await getChallengeAdmin(req);

            if (!admin) {
                res.clearCookie(CHALLENGE_COOKIE, cookieOptions);

                return res.status(401).json({
                    message: "Session de vérification expirée. Recommencez la connexion.",
                });
            }

            if (
                !admin.otpHash ||
                !admin.otpExpiresAt ||
                admin.otpExpiresAt.getTime() <= Date.now()
            ) {
                await clearOtp(admin._id);

                res.clearCookie(CHALLENGE_COOKIE, cookieOptions);

                return res.status(400).json({
                    message: "Code expiré. Recommencez la connexion.",
                });
            }

            if ((admin.otpAttempts || 0) >= OTP_MAX_ATTEMPTS) {
                await clearOtp(admin._id);

                res.clearCookie(CHALLENGE_COOKIE, cookieOptions);

                return res.status(429).json({
                    message: "Nombre maximal de tentatives atteint. Recommencez la connexion.",
                });
            }

            const submittedHash = Buffer.from(
                hashOtp(admin._id, code),
                "hex"
            );

            const storedHash = Buffer.from(admin.otpHash, "hex");

            const codeCorrect =
                submittedHash.length === storedHash.length &&
                crypto.timingSafeEqual(submittedHash, storedHash);

            if (!codeCorrect) {
                const nextAttempts = (admin.otpAttempts || 0) + 1;

                await Admin.updateOne(
                    { _id: admin._id },
                    {
                        $set: {
                            otpAttempts: nextAttempts,
                        },
                    }
                );

                if (nextAttempts >= OTP_MAX_ATTEMPTS) {
                    await clearOtp(admin._id);

                    res.clearCookie(CHALLENGE_COOKIE, cookieOptions);

                    return res.status(429).json({
                        message: "Nombre maximal de tentatives atteint. Recommencez la connexion.",
                    });
                }

                return res.status(400).json({
                    message: "Code incorrect.",
                    attemptsRemaining: OTP_MAX_ATTEMPTS - nextAttempts,
                });
            }

            // Consume the OTP before issuing the session.
            await clearOtp(admin._id);

            const token = jwt.sign(
                {
                    id: admin._id.toString(),
                    email: admin.email,
                    role: admin.role,
                },
                JWT_SECRET,
                {
                    expiresIn: "14d",
                }
            );

            res.cookie(
                AUTH_COOKIE,
                token,
                {
                    ...cookieOptions,
                    maxAge: 14 * 24 * 60 * 60 * 1000,
                }
            );

            res.clearCookie(CHALLENGE_COOKIE, cookieOptions);

            return res.json({
                message: "Connexion réussie.",
                authenticated: true,
                admin: {
                    id: admin._id,
                    email: admin.email,
                    role: admin.role,
                },
            });

        } catch (error) {
            console.error("OTP verification error:", error);

            return res.status(500).json({
                message: "Erreur serveur.",
            });
        }
    });

    // ========================================
    // CHECK AUTHENTICATION
    // ========================================

    router.get("/me", async (req, res) => {
        try {
            const token = req.cookies?.[AUTH_COOKIE];

            if (!token) {
                return res.status(401).json({
                    authenticated: false,
                });
            }

            const decoded = jwt.verify(token, JWT_SECRET);

            if (decoded.role !== "admin") {
                return res.status(403).json({
                    authenticated: false,
                });
            }

            const admin = await Admin.findById(decoded.id)
                .select("-passwordHash");

            if (
                !admin ||
                admin.role !== "admin" ||
                admin.email !== ADMIN_EMAIL
            ) {
                return res.status(401).json({
                    authenticated: false,
                });
            }

            return res.json({
                authenticated: true,
                admin: {
                    id: admin._id,
                    email: admin.email,
                    role: admin.role,
                },
            });

        } catch {
            return res.status(401).json({
                authenticated: false,
            });
        }
    });

    // ========================================
    // LOGOUT
    // ========================================

    router.post("/logout", (req, res) => {
        res.clearCookie(AUTH_COOKIE, cookieOptions);
        res.clearCookie(CHALLENGE_COOKIE, cookieOptions);

        return res.json({
            message: "Déconnexion réussie.",
            authenticated: false,
        });
    });

    export default router;
