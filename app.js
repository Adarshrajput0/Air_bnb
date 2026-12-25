require("dotenv").config();

const path = require("path");
const express = require("express");
const mongoose = require("mongoose");
const session = require("express-session");
const MongoStore = require("connect-mongo").default;

// Routes
const storeRouter = require("./routes/storeRouter");
const hostRouter = require("./routes/hostRouter");
const authRouter = require("./routes/authRouter");
const bookingRouter = require("./routes/bookingRouter");

// Utilities and controllers
const rootDir = require("./utils/pathUtils");
const errorsController = require("./controllers/error");
const User = require("./models/user");

// Initialize Express
const app = express();

// Environment variables
const PORT = process.env.PORT || 3010;
const DB_PATH = process.env.MONGODB_URI;
const SESSION_SECRET = process.env.SESSION_SECRET;

// Check environment variables
if (!DB_PATH || !SESSION_SECRET) {
  console.error(
    "ERROR: Missing MONGODB_URI or SESSION_SECRET in your .env file.",
  );
  process.exit(1);
}

// ========================================
// BASIC CONFIGURATION
// ========================================

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

// Body parsers
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Static files
app.use(express.static(path.join(rootDir, "public")));

// ========================================
// SESSION CONFIGURATION
// ========================================

app.use(
  session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,

    store: MongoStore.create({
      mongoUrl: DB_PATH,
      collectionName: "sessions",
    }),

    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 1000 * 60 * 60 * 24 * 7,
    },
  }),
);

// ========================================
// GLOBAL USER INFORMATION
// ========================================

app.use((req, res, next) => {
  res.locals.isLoggedIn = Boolean(req.session.isLoggedIn && req.session.user);

  res.locals.user = req.session.user || null;

  req.isLoggedIn = res.locals.isLoggedIn;
  req.user = res.locals.user;

  next();
});

// ========================================
// AUTHENTICATION MIDDLEWARE
// ========================================

// Check whether the user is logged in
const requireLogin = (req, res, next) => {
  if (!req.session.user) {
    return res.redirect("/login");
  }

  next();
};

// Check whether the user has host access
const requireHost = (req, res, next) => {
  if (!req.session.user) {
    return res.redirect("/login");
  }

  if (req.session.user.userType !== "host") {
    return res.redirect("/become-host");
  }

  next();
};

// ========================================
// AUTHENTICATION, GUEST AND BOOKING ROUTES
// ========================================

// app.use(authRouter);
// app.use(storeRouter);
// app.use(bookingRouter);

// ==========================================
// PUBLIC ROUTES - Accessible without login
// ==========================================
app.use(authRouter);

// ==========================================
// BECOME HOST ROUTES
// Only logged-in users can access these
// ==========================================

app.get("/become-host", requireLogin, (req, res) => {
  res.render("auth/become-host", {
    pageTitle: "Become a Host | Airbnb",
    currentPage: "become-host",
    isLoggedIn: true,
    user: req.session.user,
  });
});

app.post("/become-host", requireLogin, async (req, res, next) => {
  try {
    const User = require("./models/user");

    const updatedUser = await User.findByIdAndUpdate(
      req.session.user._id,
      { userType: "host" },
      { new: true, runValidators: true },
    ).select("-password");

    if (!updatedUser) {
      return req.session.destroy(() => res.redirect("/login"));
    }

    req.session.user = updatedUser.toObject();

    req.session.save((err) => {
      if (err) return next(err);
      res.redirect("/host-home-list");
    });
  } catch (error) {
    next(error);
  }
});

// ==========================================
// AUTHENTICATION MIDDLEWARE
// Everything below requires login
// ==========================================

app.use((req, res, next) => {
  if (!req.session || !req.session.user) {
    return res.redirect("/login");
  }

  next();
});

// ==========================================
// PROTECTED GUEST ROUTES
// ==========================================

app.use(storeRouter);
app.use(bookingRouter);

// ==========================================
// PROTECTED HOST ROUTES
// ==========================================

app.use(requireHost, hostRouter);

// ========================================
// BECOME A HOST
// IMPORTANT: These routes MUST come
// BEFORE the protected host router.
// ========================================

// Display Become a Host page
app.get("/become-host", requireLogin, (req, res) => {
  res.render("auth/become-host", {
    pageTitle: "Become a Host | Airbnb",
    currentPage: "become-host",
    isLoggedIn: true,
    user: req.session.user,
  });
});

// Activate hosting for an existing guest account
app.post("/become-host", requireLogin, async (req, res, next) => {
  try {
    const updatedUser = await User.findByIdAndUpdate(
      req.session.user._id,
      {
        userType: "host",
      },
      {
        new: true,
        runValidators: true,
      },
    ).select("-password");

    if (!updatedUser) {
      return req.session.destroy(() => {
        res.redirect("/login");
      });
    }

    // Update the existing session
    req.session.user = updatedUser.toObject();
    req.session.isLoggedIn = true;

    // Save session before redirecting
    req.session.save((err) => {
      if (err) {
        return next(err);
      }

      console.log("User successfully became a host!");

      res.redirect("/host-home-list");
    });
  } catch (error) {
    console.error("Become a Host Error:", error);
    next(error);
  }
});

// ========================================
// PROTECTED HOST ROUTES
// ========================================

// Only users with userType === "host"
// can access hostRouter routes.
app.use(requireHost, hostRouter);

// ========================================
// 404 ERROR HANDLER
// ========================================

app.use(errorsController.pageNotFound);

// ========================================
// CONNECT DATABASE AND START SERVER
// ========================================

mongoose
  .connect(DB_PATH)
  .then(() => {
    console.log("Connected to MongoDB successfully!");

    app.listen(PORT, () => {
      console.log(`Server running at http://localhost:${PORT}`);
    });
  })
  .catch((error) => {
    console.error("Error while connecting to MongoDB:", error.message);

    process.exit(1);
  });
