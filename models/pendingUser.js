const mongoose = require("mongoose");

const pendingUserSchema = new mongoose.Schema({
  firstName: {
    type: String,
    required: true,
  },

  lastName: String,

  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
  },

  password: {
    type: String,
    required: true,
  },

  otpHash: {
    type: String,
    required: true,
  },

  otpExpiresAt: {
    type: Date,
    required: true,
  },

  otpAttempts: {
    type: Number,
    default: 0,
  },

  lastSentAt: {
    type: Date,
    default: Date.now,
  },
});

// Automatically delete expired pending registrations.
// This is cleanup only; verification also checks expiry itself.
pendingUserSchema.index({ otpExpiresAt: 1 }, { expireAfterSeconds: 86400 });

module.exports = mongoose.model("PendingUser", pendingUserSchema);
