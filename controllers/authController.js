const { check, validationResult } = require("express-validator");
const crypto = require("crypto");

const User = require("../models/user");
const PendingUser = require("../models/pendingUser");
const bcrypt = require("bcryptjs");

const validateEmailDomain = require("../utils/emailValidator");
const { sendVerificationEmail } = require("../utils/emailService");

// ============================================
// OTP CONFIGURATION
// ============================================

const OTP_EXPIRY = 5 * 60 * 1000; // 5 minutes
const RESEND_COOLDOWN = 60 * 1000; // 60 seconds
const MAX_OTP_ATTEMPTS = 5;

// Hash OTP before storing it in MongoDB
const hashOTP = (otp) => {
  return crypto.createHash("sha256").update(otp).digest("hex");
};

// Compare OTP hashes safely
const compareOTP = (otp, storedHash) => {
  const inputHash = Buffer.from(hashOTP(otp), "hex");
  const savedHash = Buffer.from(storedHash, "hex");

  if (inputHash.length !== savedHash.length) {
    return false;
  }

  return crypto.timingSafeEqual(inputHash, savedHash);
};

// Generate a six-digit OTP
const generateOTP = () => {
  return crypto.randomInt(100000, 1000000).toString();
};

// ============================================
// LOGIN PAGE
// ============================================

exports.getLogin = (req, res) => {
  res.render("auth/login", {
    pageTitle: "Login | Airbnb",
    currentPage: "login",
    isLoggedIn: false,
    errors: [],
    oldInput: {
      email: "",
    },
    user: {},
  });
};

// ============================================
// SIGNUP PAGE
// ============================================

exports.getSingup = (req, res) => {
  res.render("auth/signup", {
    pageTitle: "Signup | Airbnb",
    currentPage: "signup",
    isLoggedIn: false,
    errors: [],
    oldInput: {
      firstName: "",
      lastName: "",
      email: "",
    },
    user: {},
  });
};

// Also support the correctly spelled function name
exports.getSignup = exports.getSingup;

// ============================================
// SIGNUP + EMAIL DOMAIN VALIDATION + OTP
// ============================================

exports.postSignup = [
  // First name validation
  check("firstName")
    .trim()
    .isLength({ min: 2 })
    .withMessage("First name must contain at least 2 characters.")
    .matches(/^[A-Za-z\s]+$/)
    .withMessage("First name should contain only letters."),

  // Last name validation
  check("lastName")
    .optional({ checkFalsy: true })
    .trim()
    .matches(/^[A-Za-z\s]*$/)
    .withMessage("Last name should contain only letters."),

  // Email validation
  check("email")
    .trim()
    .isEmail()
    .withMessage("Please enter a valid email address.")
    .normalizeEmail(),

  // Password validation
  check("password")
    .isLength({ min: 8 })
    .withMessage("Password must contain at least 8 characters.")
    .matches(/[A-Z]/)
    .withMessage("Password must contain at least one uppercase letter.")
    .matches(/[a-z]/)
    .withMessage("Password must contain at least one lowercase letter.")
    .matches(/[0-9]/)
    .withMessage("Password must contain at least one number.")
    .matches(/[!@&]/)
    .withMessage(
      "Password must contain at least one special character (!, @, &).",
    ),

  // Confirm password
  check("confirmPassword").custom((value, { req }) => {
    if (value !== req.body.password) {
      throw new Error("Passwords do not match.");
    }

    return true;
  }),

  // Terms and conditions
  check("terms")
    .equals("on")
    .withMessage("Please accept the terms and conditions."),

  // Main signup controller
  async (req, res, next) => {
    try {
      const errors = validationResult(req);

      const { firstName, lastName, password } = req.body;
      const email = (req.body.email || "").trim().toLowerCase();

      // Handle normal form validation errors
      if (!errors.isEmpty()) {
        return res.status(400).render("auth/signup", {
          pageTitle: "Signup | Airbnb",
          currentPage: "signup",
          isLoggedIn: false,
          errors: errors.array(),
          oldInput: {
            firstName,
            lastName,
            email,
          },
          user: {},
        });
      }

      // ======================================
      // CHECK EMAIL DOMAIN / MX RECORDS
      // ======================================

      const emailCheck = await validateEmailDomain(email);

      if (emailCheck.valid === false) {
        return res.status(400).render("auth/signup", {
          pageTitle: "Signup | Airbnb",
          currentPage: "signup",
          isLoggedIn: false,
          errors: [
            {
              msg: emailCheck.message,
            },
          ],
          oldInput: {
            firstName,
            lastName,
            email,
          },
          user: {},
        });
      }

      // DNS/network failure: don't treat it as an invalid email
      if (emailCheck.valid === null) {
        return res.status(503).render("auth/signup", {
          pageTitle: "Signup | Airbnb",
          currentPage: "signup",
          isLoggedIn: false,
          errors: [
            {
              msg: emailCheck.message,
            },
          ],
          oldInput: {
            firstName,
            lastName,
            email,
          },
          user: {},
        });
      }

      // ======================================
      // CHECK EXISTING USER
      // ======================================

      const existingUser = await User.findOne({ email });

      if (existingUser) {
        return res.status(400).render("auth/signup", {
          pageTitle: "Signup | Airbnb",
          currentPage: "signup",
          isLoggedIn: false,
          errors: [
            {
              msg: "An account with this email already exists. Please log in.",
            },
          ],
          oldInput: {
            firstName,
            lastName,
            email,
          },
          user: {},
        });
      }

      // ======================================
      // HASH PASSWORD
      // ======================================

      const hashedPassword = await bcrypt.hash(password, 12);

      // ======================================
      // GENERATE OTP
      // ======================================

      const otp = generateOTP();
      const otpHash = hashOTP(otp);

      const otpExpiresAt = new Date(Date.now() + OTP_EXPIRY);

      // Save pending signup information
      await PendingUser.findOneAndUpdate(
        { email },
        {
          firstName: firstName.trim(),
          lastName: (lastName || "").trim(),
          email,
          password: hashedPassword,
          otpHash,
          otpExpiresAt,
          otpAttempts: 0,
          lastSentAt: new Date(),
        },
        {
          upsert: true,
          new: true,
          runValidators: true,
          setDefaultsOnInsert: true,
        },
      );

      // ======================================
      // SEND OTP EMAIL
      // ======================================

      try {
        await sendVerificationEmail(email, firstName, otp);
      } catch (emailError) {
        console.error("OTP email sending failed:", emailError.message);

        return res.status(503).render("auth/signup", {
          pageTitle: "Signup | Airbnb",
          currentPage: "signup",
          isLoggedIn: false,
          errors: [
            {
              msg: "We could not send your verification email. Please try again.",
            },
          ],
          oldInput: {
            firstName,
            lastName,
            email,
          },
          user: {},
        });
      }

      // Redirect to OTP verification page
      return res.redirect(`/verify-email?email=${encodeURIComponent(email)}`);
    } catch (error) {
      console.error("Signup Error:", error);
      next(error);
    }
  },
];

// ============================================
// VERIFY EMAIL PAGE
// ============================================

exports.getVerifyEmail = (req, res) => {
  const email = (req.query.email || "").trim().toLowerCase();

  res.render("auth/verify-email", {
    pageTitle: "Verify Your Email | Airbnb",
    currentPage: "verify-email",
    isLoggedIn: false,
    email,
    errors: [],
    user: {},
  });
};

// ============================================
// VERIFY OTP
// ============================================

exports.postVerifyEmail = async (req, res, next) => {
  try {
    const email = (req.body.email || "").trim().toLowerCase();
    const otp = (req.body.otp || "").trim();

    if (!email || !/^\d{6}$/.test(otp)) {
      return res.status(400).render("auth/verify-email", {
        pageTitle: "Verify Your Email | Airbnb",
        currentPage: "verify-email",
        isLoggedIn: false,
        email,
        errors: [
          {
            msg: "Please enter a valid six-digit verification code.",
          },
        ],
        user: {},
      });
    }

    const pendingUser = await PendingUser.findOne({ email });

    if (!pendingUser) {
      return res.status(400).render("auth/verify-email", {
        pageTitle: "Verify Your Email | Airbnb",
        currentPage: "verify-email",
        isLoggedIn: false,
        email,
        errors: [
          {
            msg: "Verification session not found. Please sign up again.",
          },
        ],
        user: {},
      });
    }

    // Check OTP expiry
    if (Date.now() > new Date(pendingUser.otpExpiresAt).getTime()) {
      return res.status(400).render("auth/verify-email", {
        pageTitle: "Verify Your Email | Airbnb",
        currentPage: "verify-email",
        isLoggedIn: false,
        email,
        errors: [
          {
            msg: "Your OTP has expired. Please request a new one.",
          },
        ],
        user: {},
      });
    }

    // Check maximum attempts
    if (pendingUser.otpAttempts >= MAX_OTP_ATTEMPTS) {
      return res.status(429).render("auth/verify-email", {
        pageTitle: "Verify Your Email | Airbnb",
        currentPage: "verify-email",
        isLoggedIn: false,
        email,
        errors: [
          {
            msg: "Too many incorrect attempts. Please request a new OTP.",
          },
        ],
        user: {},
      });
    }

    // Compare entered OTP with stored OTP hash
    const isOTPValid = compareOTP(otp, pendingUser.otpHash);

    if (!isOTPValid) {
      pendingUser.otpAttempts += 1;
      await pendingUser.save();

      return res.status(400).render("auth/verify-email", {
        pageTitle: "Verify Your Email | Airbnb",
        currentPage: "verify-email",
        isLoggedIn: false,
        email,
        errors: [
          {
            msg: "Incorrect OTP. Please check your email and try again.",
          },
        ],
        user: {},
      });
    }

    // ======================================
    // CREATE VERIFIED USER
    // ======================================

    const existingUser = await User.findOne({ email });

    if (existingUser) {
      await PendingUser.deleteOne({ email });

      return res.redirect("/login");
    }

    await User.create({
      firstName: pendingUser.firstName,
      lastName: pendingUser.lastName,
      email: pendingUser.email,
      password: pendingUser.password,
      userType: "guest",
      isEmailVerified: true,
    });

    // Delete pending signup information
    await PendingUser.deleteOne({ email });

    return res.redirect("/login?verified=true");
  } catch (error) {
    console.error("OTP Verification Error:", error);
    next(error);
  }
};

// ============================================
// RESEND OTP
// ============================================

exports.resendOTP = async (req, res, next) => {
  try {
    const email = (req.body.email || "").trim().toLowerCase();

    if (!email) {
      return res.redirect("/signup");
    }

    const pendingUser = await PendingUser.findOne({ email });

    if (!pendingUser) {
      return res.redirect("/signup");
    }

    // Check resend cooldown
    const timeSinceLastSent =
      Date.now() - new Date(pendingUser.lastSentAt).getTime();

    if (timeSinceLastSent < RESEND_COOLDOWN) {
      return res.status(429).render("auth/verify-email", {
        pageTitle: "Verify Your Email | Airbnb",
        currentPage: "verify-email",
        isLoggedIn: false,
        email,
        errors: [
          {
            msg: "Please wait 60 seconds before requesting another OTP.",
          },
        ],
        user: {},
      });
    }

    // Generate a new OTP
    const otp = generateOTP();

    pendingUser.otpHash = hashOTP(otp);
    pendingUser.otpExpiresAt = new Date(Date.now() + OTP_EXPIRY);
    pendingUser.otpAttempts = 0;
    pendingUser.lastSentAt = new Date();

    await pendingUser.save();

    // Send new OTP
    await sendVerificationEmail(email, pendingUser.firstName, otp);

    return res.redirect(`/verify-email?email=${encodeURIComponent(email)}`);
  } catch (error) {
    console.error("Resend OTP Error:", error);
    next(error);
  }
};

// ============================================
// LOGIN
// ============================================

exports.postLogin = async (req, res, next) => {
  try {
    const email = (req.body.email || "").trim().toLowerCase();
    const password = req.body.password || "";

    const user = await User.findOne({ email });

    if (!user) {
      return res.status(401).render("auth/login", {
        pageTitle: "Login | Airbnb",
        currentPage: "login",
        isLoggedIn: false,
        errors: [
          {
            msg: "Invalid email or password.",
          },
        ],
        oldInput: {
          email,
        },
        user: {},
      });
    }

    const passwordMatch = await bcrypt.compare(password, user.password);

    if (!passwordMatch) {
      return res.status(401).render("auth/login", {
        pageTitle: "Login | Airbnb",
        currentPage: "login",
        isLoggedIn: false,
        errors: [
          {
            msg: "Invalid email or password.",
          },
        ],
        oldInput: {
          email,
        },
        user: {},
      });
    }

    // Prevent login before email verification
    if (!user.isEmailVerified) {
      return res.status(403).render("auth/login", {
        pageTitle: "Login | Airbnb",
        currentPage: "login",
        isLoggedIn: false,
        errors: [
          {
            msg: "Please verify your email address before logging in.",
          },
        ],
        oldInput: {
          email,
        },
        user: {},
      });
    }

    // Store user information in session
    req.session.isLoggedIn = true;

    req.session.user = {
      _id: user._id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      userType: user.userType,
      favourites: user.favourites || [],
    };

    req.session.save((error) => {
      if (error) {
        return next(error);
      }

      if (user.userType === "host") {
        return res.redirect("/host-home-list");
      }

      return res.redirect("/");
    });
  } catch (error) {
    console.error("Login Error:", error);
    next(error);
  }
};

// ============================================
// LOGOUT
// ============================================

exports.postLogout = (req, res, next) => {
  req.session.destroy((error) => {
    if (error) {
      return next(error);
    }

    res.clearCookie("connect.sid");
    return res.redirect("/login");
  });
};
