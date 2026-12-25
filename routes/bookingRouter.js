const express = require("express");
const router = express.Router();

const bookingController = require("../controllers/bookingController");
const Booking = require("../models/booking");

// ============================================
// AUTHENTICATION MIDDLEWARE
// ============================================

const isAuth = (req, res, next) => {
  if (!req.session.user) {
    // Return JSON for API requests
    if (req.method === "POST") {
      return res.status(401).json({
        success: false,
        message: "Please log in before continuing.",
      });
    }

    return res.redirect("/login");
  }

  next();
};

// ============================================
// CREATE BOOKING AND RAZORPAY ORDER
// ============================================

router.post("/bookings", isAuth, bookingController.postBooking);

// ============================================
// VERIFY RAZORPAY PAYMENT
// ============================================

router.post(
  "/bookings/verify-payment",
  isAuth,
  bookingController.verifyPayment,
);

// CHECK PROPERTY AVAILABILITY
router.post(
  "/bookings/check-availability",
  isAuth,
  bookingController.checkAvailability,
);

// ============================================
// DISPLAY MY BOOKINGS
// ============================================

router.get("/bookings", isAuth, async (req, res, next) => {
  try {
    const bookings = await Booking.find({
      user: req.session.user._id,
    })
      .populate("home")
      .sort({ createdAt: -1 });

    res.render("store/bookings", {
      bookings,
      pageTitle: "My Bookings | Airbnb",
      isLoggedIn: req.session.isLoggedIn,
      user: req.session.user,
    });
  } catch (error) {
    next(error);
  }
});

// ============================================
// DELETE BOOKING
// ============================================

router.post("/bookings/delete/:id", isAuth, bookingController.deleteBooking);

module.exports = router;
