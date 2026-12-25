const mongoose = require("mongoose");
const Home = require("../models/home");
const Booking = require("../models/booking");

const dashboardPath = "/host-home-list";

exports.getAddHome = (req, res) => {
  res.render("host/edithome", {
    pageTitle: "Add a Property | Airbnb",
    currentPage: "addHome",
    editing: false,
    isLoggedIn: req.isLoggedIn,
    user: req.session.user,
  });
};

exports.getEditHome = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.homeId))
      return res.redirect(dashboardPath);
    const home = await Home.findOne({
      _id: req.params.homeId,
      owner: req.session.user._id,
    });
    if (!home) return res.redirect(dashboardPath);
    res.render("host/edithome", {
      home,
      pageTitle: "Edit Property | Airbnb",
      currentPage: "host-homes",
      editing: true,
      isLoggedIn: req.isLoggedIn,
      user: req.session.user,
    });
  } catch (error) {
    next(error);
  }
};

exports.getHostHomes = async (req, res, next) => {
  try {
    const registeredHomes = await Home.find({
      owner: req.session.user._id,
    }).sort({ _id: -1 });
    res.render("host/host-home-list", {
      registeredHomes,
      pageTitle: "Host Dashboard | Airbnb",
      currentPage: "host-homes",
      isLoggedIn: req.isLoggedIn,
      user: req.session.user,
    });
  } catch (error) {
    next(error);
  }
};

exports.postAddHome = async (req, res, next) => {
  try {
    const {
      houseName,
      price,
      location,
      rating,
      description,
      maxguest,
      propertytype,
    } = req.body;

    // Get all uploaded image URLs.
    const photos = (req.files || []).map((file) => file.path);

    // Require at least one image.
    if (photos.length === 0) {
      return res.status(422).send("Please upload at least one property photo.");
    }

    // Maximum 10 photos.
    if (photos.length > 10) {
      return res.status(422).send("Maximum 10 photos are allowed.");
    }

    await Home.create({
      houseName,
      price: Number(price),
      location,
      rating: Number(rating || 0),
      description,
      maxguest: Number(maxguest),
      propertytype,

      // Save all images.
      photos: photos,

      // First image becomes the cover photo.
      photo: photos[0],

      owner: req.session.user._id,
    });

    res.redirect("/host-home-list");
  } catch (error) {
    next(error);
  }
};

exports.postEditHome = async (req, res, next) => {
  try {
    const {
      id,
      houseName,
      price,
      location,
      rating,
      description,
      maxguest,
      propertytype,
    } = req.body;

    if (!mongoose.isValidObjectId(id)) {
      return res.redirect("/host-home-list");
    }

    const home = await Home.findOne({
      _id: id,
      owner: req.session.user._id,
    });

    if (!home) {
      return res.status(404).send("Property not found.");
    }

    const existingPhotos = home.photos?.length
      ? home.photos
      : home.photo
        ? [home.photo]
        : [];

    const newPhotos = (req.files || []).map((file) => file.path);

    if (existingPhotos.length + newPhotos.length > 10) {
      return res.status(422).send("Maximum 10 photos are allowed.");
    }

    const allPhotos = [...existingPhotos, ...newPhotos];

    Object.assign(home, {
      houseName,
      price: Number(price),
      location,
      rating: Number(rating || 0),
      description,
      maxguest: Number(maxguest),
      propertytype,
      photos: allPhotos,
      photo: allPhotos[0] || "",
    });

    await home.save();

    res.redirect("/host-home-list");
  } catch (error) {
    next(error);
  }
};

exports.postDeleteHome = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.homeId))
      return res.redirect(dashboardPath);
    await Home.findOneAndDelete({
      _id: req.params.homeId,
      owner: req.session.user._id,
    });
    res.redirect(dashboardPath);
  } catch (error) {
    next(error);
  }
};

// Show booking requests for properties owned by the signed-in host.
exports.getReservations = async (req, res, next) => {
  try {
    const homes = await Home.find({ owner: req.session.user._id }).select(
      "_id houseName",
    );
    const homeIds = homes.map((home) => home._id);
    const reservations = await Booking.find({ home: { $in: homeIds } })
      .populate("home", "houseName photo location")
      .populate("user", "firstName lastName email")
      .sort({ createdAt: -1 });

    res.render("host/reservations", {
      reservations,
      pageTitle: "Reservations | Airbnb Host",
      currentPage: "reservations",
      isLoggedIn: req.isLoggedIn,
      user: req.session.user,
    });
  } catch (error) {
    next(error);
  }
};

// Hosts can update only bookings attached to their own properties.
// ============================================
// UPDATE RESERVATION STATUS
// HOST CAN CONFIRM OR DECLINE WITH A REASON
// ============================================

exports.postUpdateReservationStatus = async (req, res, next) => {
  try {
    const { status, cancellationReason } = req.body;
    const { bookingId } = req.params;

    if (!mongoose.isValidObjectId(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid reservation.",
      });
    }

    if (!["Confirmed", "Declined"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid reservation status.",
      });
    }

    const booking = await Booking.findById(bookingId).populate(
      "home",
      "owner houseName",
    );

    if (
      !booking ||
      !booking.home ||
      String(booking.home.owner) !== String(req.session.user._id)
    ) {
      return res.status(404).json({
        success: false,
        message: "Reservation not found or access denied.",
      });
    }

    // Do not allow changing an already declined reservation.
    if (booking.status === "Declined") {
      return res.status(400).json({
        success: false,
        message: "This reservation has already been declined.",
      });
    }

    // Require a reason when declining.
    if (status === "Declined") {
      const reason = String(cancellationReason || "").trim();

      if (!reason) {
        return res.status(400).json({
          success: false,
          message: "Please provide a reason for declining this reservation.",
        });
      }

      if (reason.length > 500) {
        return res.status(400).json({
          success: false,
          message: "The reason cannot exceed 500 characters.",
        });
      }

      booking.cancellationReason = reason;
    }

    if (status === "Confirmed") {
      booking.cancellationReason = null;
    }

    booking.status = status;

    await booking.save();

    return res.redirect("/host/reservations");
  } catch (error) {
    console.error("Update reservation error:", error);
    next(error);
  }
};

// Earnings are calculated from confirmed bookings only; no payment gateway is connected yet.
exports.getEarnings = async (req, res, next) => {
  try {
    const homes = await Home.find({ owner: req.session.user._id }).select(
      "_id houseName",
    );
    const homeIds = homes.map((home) => home._id);
    const bookings = await Booking.find({
      home: { $in: homeIds },
      status: "Confirmed",
    })
      .populate("home", "houseName")
      .sort({ createdAt: -1 });
    const totalEarnings = bookings.reduce(
      (sum, booking) => sum + Number(booking.totalPrice || 0),
      0,
    );

    res.render("host/earnings", {
      bookings,
      totalEarnings,
      confirmedBookings: bookings.length,
      pageTitle: "Earnings | Airbnb Host",
      currentPage: "earnings",
      isLoggedIn: req.isLoggedIn,
      user: req.session.user,
    });
  } catch (error) {
    next(error);
  }
};
