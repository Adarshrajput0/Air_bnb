const express = require("express");
const hostRouter = express.Router();

const hostController = require("../controllers/hostController");
const upload = require("../utils/multer");

// Add property
hostRouter.get("/add-home", hostController.getAddHome);

hostRouter.post(
  "/add-home",
  upload.array("photos", 10),
  hostController.postAddHome,
);

// Host dashboard
hostRouter.get("/host-home-list", hostController.getHostHomes);

// Reservations
hostRouter.get("/host/reservations", hostController.getReservations);

hostRouter.post(
  "/host/reservations/:bookingId/status",
  hostController.postUpdateReservationStatus,
);

// Earnings
hostRouter.get("/host/earnings", hostController.getEarnings);

// Edit property
hostRouter.get("/edithome/:homeId", hostController.getEditHome);

hostRouter.post(
  "/edithome",
  upload.array("photos", 10),
  hostController.postEditHome,
);

// Delete property
hostRouter.post("/delete-home/:homeId", hostController.postDeleteHome);

module.exports = hostRouter;
