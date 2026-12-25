const mongoose = require("mongoose");
const crypto = require("crypto");
const Razorpay = require("razorpay");

const Booking = require("../models/booking");
const Home = require("../models/home");

// ============================================
// RAZORPAY CONFIGURATION
// ============================================

const getRazorpayInstance = () => {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    throw new Error(
      "Razorpay API credentials are missing. Check your .env file.",
    );
  }

  return new Razorpay({
    key_id: keyId,
    key_secret: keySecret,
  });
};

// ============================================
// CREATE BOOKING AND RAZORPAY ORDER
// ============================================

exports.postBooking = async (req, res) => {
  let currentStage = "Starting booking request";

  try {
    // ----------------------------------------
    // 1. CHECK AUTHENTICATION
    // ----------------------------------------

    currentStage = "Checking user authentication";

    if (!req.session || !req.session.user) {
      return res.status(401).json({
        success: false,
        message: "Please log in before booking.",
      });
    }

    const { homeId, checkIn, checkOut, guests } = req.body;

    const userId = req.session.user._id;

    console.log("\n========== BOOKING REQUEST ==========");
    console.log("User ID:", userId);
    console.log("Home ID:", homeId);
    console.log("Check-in:", checkIn);
    console.log("Check-out:", checkOut);
    console.log("Guests:", guests);
    console.log("=====================================\n");

    // ----------------------------------------
    // 2. VALIDATE PROPERTY ID
    // ----------------------------------------

    currentStage = "Validating property ID";

    if (!mongoose.isValidObjectId(homeId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid property ID.",
      });
    }

    // ----------------------------------------
    // 3. FIND PROPERTY
    // ----------------------------------------

    currentStage = "Finding property in MongoDB";

    const property = await Home.findById(homeId);

    if (!property) {
      return res.status(404).json({
        success: false,
        message: "Property not found.",
      });
    }

    // ----------------------------------------
    // 4. PREVENT HOST FROM BOOKING OWN PROPERTY
    // ----------------------------------------

    currentStage = "Checking property ownership";

    const propertyOwnerId = property.owner ? property.owner.toString() : null;

    if (propertyOwnerId === userId.toString()) {
      return res.status(403).json({
        success: false,
        message: "You cannot book your own property.",
      });
    }

    // ----------------------------------------
    // 5. VALIDATE DATES
    // ----------------------------------------

    currentStage = "Validating booking dates";

    const datePattern = /^\d{4}-\d{2}-\d{2}$/;

    if (!datePattern.test(checkIn || "") || !datePattern.test(checkOut || "")) {
      return res.status(400).json({
        success: false,
        message: "Please select valid check-in and check-out dates.",
      });
    }

    const startDate = new Date(`${checkIn}T00:00:00.000Z`);
    const endDate = new Date(`${checkOut}T00:00:00.000Z`);

    if (
      Number.isNaN(startDate.getTime()) ||
      Number.isNaN(endDate.getTime()) ||
      startDate.toISOString().slice(0, 10) !== checkIn ||
      endDate.toISOString().slice(0, 10) !== checkOut
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking dates.",
      });
    }

    if (startDate >= endDate) {
      return res.status(400).json({
        success: false,
        message: "Check-out must be after check-in.",
      });
    }

    // ----------------------------------------
    // 6. PREVENT PAST CHECK-IN
    // ----------------------------------------

    currentStage = "Checking check-in date";

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    if (startDate < today) {
      return res.status(400).json({
        success: false,
        message: "Check-in date cannot be in the past.",
      });
    }

    // ----------------------------------------
    // 7. CALCULATE NUMBER OF NIGHTS
    // ----------------------------------------

    currentStage = "Calculating booking duration";

    const nights = Math.round((endDate - startDate) / (1000 * 60 * 60 * 24));

    if (nights < 1) {
      return res.status(400).json({
        success: false,
        message: "Please select at least one night.",
      });
    }

    // ----------------------------------------
    // 8. VALIDATE GUEST COUNT
    // ----------------------------------------

    currentStage = "Validating guest count";

    const guestCount = Number(guests);
    const maxGuests = Number(property.maxguest);

    if (
      !Number.isInteger(guestCount) ||
      guestCount < 1 ||
      !Number.isInteger(maxGuests) ||
      maxGuests < 1 ||
      guestCount > maxGuests
    ) {
      return res.status(400).json({
        success: false,
        message: `This property allows a maximum of ${maxGuests} guests.`,
      });
    }

    // ----------------------------------------
    // 9. CALCULATE TOTAL PRICE
    // ----------------------------------------

    currentStage = "Calculating booking price";

    const pricePerNight = Number(property.price);

    if (!Number.isFinite(pricePerNight) || pricePerNight <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid property price.",
      });
    }

    const totalPrice = nights * pricePerNight;

    const amountInPaise = Math.round(totalPrice * 100);

    if (!Number.isSafeInteger(amountInPaise) || amountInPaise <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment amount.",
      });
    }

    console.log("Booking nights:", nights);
    console.log("Price per night:", pricePerNight);
    console.log("Total price:", totalPrice);
    console.log("Amount in paise:", amountInPaise);

    // ----------------------------------------
    // 10. INITIALIZE RAZORPAY
    // ----------------------------------------

    currentStage = "Initializing Razorpay";

    const razorpay = getRazorpayInstance();

    // ----------------------------------------
    // 11. CREATE RAZORPAY ORDER
    // ----------------------------------------

    currentStage = "Creating Razorpay order";

    const receipt = `booking_${Date.now()}_${crypto
      .randomBytes(4)
      .toString("hex")}`;

    const razorpayOrder = await razorpay.orders.create({
      amount: amountInPaise,
      currency: "INR",
      receipt,

      notes: {
        homeId: property._id.toString(),
        userId: userId.toString(),
      },
    });

    if (!razorpayOrder || !razorpayOrder.id) {
      throw new Error("Razorpay did not return a valid order.");
    }

    console.log("Razorpay order created:", razorpayOrder.id);

    // ----------------------------------------
    // 12. SAVE BOOKING IN MONGODB
    // ----------------------------------------

    currentStage = "Saving booking to MongoDB";

    const booking = await Booking.create({
      home: property._id,
      user: userId,

      checkInDate: startDate,
      checkOutDate: endDate,

      guests: guestCount,

      totalPrice,
      amountInPaise,

      status: "Pending Payment",
      paymentStatus: "Pending",

      razorpayOrderId: razorpayOrder.id,
    });

    console.log("Booking saved:", booking._id);

    // ----------------------------------------
    // 13. SEND PAYMENT DETAILS TO FRONTEND
    // ----------------------------------------

    currentStage = "Sending payment details to frontend";

    return res.status(200).json({
      success: true,
      message: "Payment order created successfully.",

      bookingId: booking._id,

      key: process.env.RAZORPAY_KEY_ID,

      order: {
        id: razorpayOrder.id,
        amount: razorpayOrder.amount,
        currency: razorpayOrder.currency,
      },

      property: {
        name: property.houseName,
        description: `${nights} night(s) stay`,
      },

      customer: {
        name: req.session.user.firstName || "",
        email: req.session.user.email || "",
      },
    });
  } catch (error) {
    console.error("\n========== BOOKING CREATION ERROR ==========");
    console.error("Failed stage:", currentStage);
    console.error("Error type:", typeof error);
    console.error("Error value:");

    console.dir(error, {
      depth: null,
      colors: true,
    });

    console.error("Error message:", error?.message);
    console.error("Error stack:", error?.stack);

    if (error?.response) {
      console.error("Razorpay response:", error.response);
    }

    console.error("============================================\n");

    return res.status(500).json({
      success: false,
      message: "Unable to create booking. Please try again.",
      failedStage: currentStage,
    });
  }
};

// ============================================
// VERIFY RAZORPAY PAYMENT
// ============================================

exports.verifyPayment = async (req, res) => {
  let currentStage = "Starting payment verification";

  try {
    // ----------------------------------------
    // 1. CHECK AUTHENTICATION
    // ----------------------------------------

    currentStage = "Checking user authentication";

    if (!req.session || !req.session.user) {
      return res.status(401).json({
        success: false,
        message: "Please log in again.",
      });
    }

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } =
      req.body;

    // ----------------------------------------
    // 2. VALIDATE PAYMENT DETAILS
    // ----------------------------------------

    currentStage = "Validating payment details";

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({
        success: false,
        message: "Payment verification details are missing.",
      });
    }

    // ----------------------------------------
    // 3. FIND USER BOOKING
    // ----------------------------------------

    currentStage = "Finding booking in MongoDB";

    const booking = await Booking.findOne({
      razorpayOrderId: razorpay_order_id,
      user: req.session.user._id,
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found.",
      });
    }

    // ----------------------------------------
    // 4. PREVENT DUPLICATE VERIFICATION
    // ----------------------------------------

    if (booking.paymentStatus === "Paid") {
      return res.json({
        success: true,
        message: "Payment has already been verified.",
        redirectUrl: "/bookings",
      });
    }

    // ----------------------------------------
    // 5. CHECK RAZORPAY SECRET
    // ----------------------------------------

    currentStage = "Checking Razorpay credentials";

    if (!process.env.RAZORPAY_KEY_SECRET) {
      throw new Error("Razorpay secret key is missing.");
    }

    // ----------------------------------------
    // 6. VERIFY PAYMENT SIGNATURE
    // ----------------------------------------

    currentStage = "Verifying payment signature";

    const generatedSignature = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(`${booking.razorpayOrderId}|${razorpay_payment_id}`)
      .digest("hex");

    const receivedBuffer = Buffer.from(razorpay_signature, "hex");

    const generatedBuffer = Buffer.from(generatedSignature, "hex");

    const signatureValid =
      receivedBuffer.length === generatedBuffer.length &&
      crypto.timingSafeEqual(receivedBuffer, generatedBuffer);

    if (!signatureValid) {
      return res.status(400).json({
        success: false,
        message: "Payment signature verification failed.",
      });
    }

    // ----------------------------------------
    // 7. VERIFY PAYMENT WITH RAZORPAY
    // ----------------------------------------

    currentStage = "Fetching payment from Razorpay";

    const razorpay = getRazorpayInstance();

    const payment = await razorpay.payments.fetch(razorpay_payment_id);

    if (
      payment.order_id !== booking.razorpayOrderId ||
      Number(payment.amount) !== booking.amountInPaise ||
      payment.currency !== "INR"
    ) {
      return res.status(400).json({
        success: false,
        message: "Payment details do not match this booking.",
      });
    }

    // ----------------------------------------
    // 8. CHECK PAYMENT STATUS
    // ----------------------------------------

    currentStage = "Checking payment capture status";

    if (payment.status !== "captured") {
      if (payment.status === "authorized") {
        booking.paymentStatus = "Authorized";
        await booking.save();

        return res.status(409).json({
          success: false,
          message: "Payment is authorized but not yet captured.",
        });
      }

      return res.status(400).json({
        success: false,
        message: "Payment has not been captured successfully.",
      });
    }

    // ----------------------------------------
    // 9. UPDATE BOOKING
    // ----------------------------------------

    currentStage = "Updating booking payment status";

    booking.razorpayPaymentId = razorpay_payment_id;
    booking.razorpaySignature = razorpay_signature;

    booking.paymentStatus = "Paid";
    booking.status = "Applied";

    booking.paymentMethod = payment.method || null;

    await booking.save();

    console.log("Payment successfully verified:", booking._id);

    return res.status(200).json({
      success: true,
      message: "Payment successful! Your booking has been submitted.",
      redirectUrl: "/bookings",
    });
  } catch (error) {
    console.error("\n========== PAYMENT VERIFICATION ERROR ==========");
    console.error("Failed stage:", currentStage);
    console.dir(error, { depth: null });
    console.error("Message:", error?.message);
    console.error("Stack:", error?.stack);
    console.error("=================================================\n");

    return res.status(500).json({
      success: false,
      message:
        "Unable to verify payment. Please contact support if money was deducted.",
    });
  }
};

// ============================================
// DELETE BOOKING
// ============================================

exports.deleteBooking = async (req, res) => {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect("/login");
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.redirect("/bookings");
    }

    const booking = await Booking.findById(req.params.id);

    if (
      !booking ||
      booking.user.toString() !== req.session.user._id.toString()
    ) {
      return res.redirect("/bookings");
    }

    // Do not silently delete paid bookings.
    if (booking.paymentStatus === "Paid") {
      return res
        .status(403)
        .send(
          "This booking has a successful payment. Please use the cancellation process.",
        );
    }

    await Booking.findByIdAndDelete(req.params.id);

    return res.redirect("/bookings");
  } catch (error) {
    console.error("Delete Booking Error:");
    console.dir(error, { depth: null });

    return res.redirect("/bookings");
  }
};

// ============================================
// CHECK PROPERTY AVAILABILITY
// ============================================

exports.checkAvailability = async (req, res) => {
  try {
    const { homeId, checkIn, checkOut, guests } = req.body;

    // Validate required fields
    if (!homeId || !checkIn || !checkOut || !guests) {
      return res.status(400).json({
        success: false,
        message: "Please provide all booking details.",
      });
    }

    if (!mongoose.isValidObjectId(homeId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid property.",
      });
    }

    // Parse dates as UTC calendar dates
    const startDate = new Date(`${checkIn}T00:00:00.000Z`);
    const endDate = new Date(`${checkOut}T00:00:00.000Z`);

    if (
      Number.isNaN(startDate.getTime()) ||
      Number.isNaN(endDate.getTime()) ||
      startDate.toISOString().slice(0, 10) !== checkIn ||
      endDate.toISOString().slice(0, 10) !== checkOut ||
      endDate <= startDate
    ) {
      return res.status(400).json({
        success: false,
        message: "Please select valid check-in and check-out dates.",
      });
    }

    const guestCount = Number(guests);

    if (!Number.isInteger(guestCount) || guestCount < 1) {
      return res.status(400).json({
        success: false,
        message: "Please select a valid number of guests.",
      });
    }

    // Find property
    const home = await Home.findById(homeId);

    if (!home) {
      return res.status(404).json({
        success: false,
        message: "Property not found.",
      });
    }

    // Check guest capacity
    if (guestCount > Number(home.maxguest)) {
      return res.status(400).json({
        success: false,
        available: false,
        message: `This property allows a maximum of ${home.maxguest} guests.`,
      });
    }

    // Consider active bookings and recent unpaid orders.
    // Unpaid orders temporarily hold dates for 15 minutes.
    const holdExpiry = new Date(Date.now() - 15 * 60 * 1000);

    const conflictingBooking = await Booking.findOne({
      home: homeId,

      checkInDate: { $lt: endDate },
      checkOutDate: { $gt: startDate },

      $or: [
        {
          paymentStatus: { $in: ["Paid", "Authorized"] },
        },
        {
          status: "Confirmed",
        },
        {
          status: "Pending Payment",
          paymentStatus: "Pending",
          createdAt: { $gte: holdExpiry },
        },
      ],
    });

    if (conflictingBooking) {
      return res.status(200).json({
        success: true,
        available: false,
        message:
          "Sorry, this property is already booked for the selected dates. Please choose different dates.",
      });
    }

    // Calculate number of nights
    const millisecondsPerDay = 24 * 60 * 60 * 1000;

    const nights = Math.round((endDate - startDate) / millisecondsPerDay);

    const pricePerNight = Number(home.price);

    const totalPrice = nights * pricePerNight;

    if (
      !Number.isFinite(pricePerNight) ||
      pricePerNight <= 0 ||
      !Number.isFinite(totalPrice)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid property pricing.",
      });
    }

    return res.status(200).json({
      success: true,
      available: true,
      message:
        "Great news! This property is available for your selected dates.",
      booking: {
        nights,
        pricePerNight,
        totalPrice,
        checkIn,
        checkOut,
        guests: guestCount,
      },
    });
  } catch (error) {
    console.error("Availability Check Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to check availability. Please try again.",
    });
  }
};
