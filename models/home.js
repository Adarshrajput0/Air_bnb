const mongoose = require("mongoose");

const homeSchema = new mongoose.Schema(
  {
    houseName: {
      type: String,
      required: true,
      trim: true,
    },

    price: {
      type: Number,
      required: true,
    },

    location: {
      type: String,
      required: true,
      trim: true,
    },

    rating: {
      type: Number,
      default: 0,
    },

    // Keep this field for older property listings.
    photo: {
      type: String,
    },

    // New field: supports multiple property images.
    photos: {
      type: [String],
      default: [],
    },

    description: {
      type: String,
    },

    maxguest: {
      type: Number,
      required: true,
    },

    propertytype: {
      type: String,
      required: true,
    },

    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  {
    timestamps: true,
  },
);

module.exports = mongoose.model("Home", homeSchema);
