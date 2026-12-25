const express = require("express");
const authRouter = express.Router();

const authController = require("../controllers/authController");

// LOGIN
authRouter.get("/login", authController.getLogin);
authRouter.post("/login", authController.postLogin);

// SIGNUP
authRouter.get("/signup", authController.getSingup);
authRouter.post("/signup", authController.postSignup);

// EMAIL VERIFICATION
authRouter.get("/verify-email", authController.getVerifyEmail);
authRouter.post("/verify-email", authController.postVerifyEmail);

// RESEND OTP
authRouter.post("/resend-otp", authController.resendOTP);

// LOGOUT
authRouter.post("/logout", authController.postLogout);

module.exports = authRouter;
