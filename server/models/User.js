import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import {
  SKIN_TYPES,
  HAIR_TYPES,
  SHOPPING_FOR,
  BUDGETS,
  SKIN_CONCERNS,
  HAIR_CONCERNS,
} from "../config/beautyProfile.js";

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    password: {
      type: String,
      required: true,
      minlength: 6,
    },

    // Set whenever the password changes (see the pre-save hook below), so
    // authMiddleware can reject a JWT that was issued before the change —
    // otherwise a token stolen before a password reset would stay valid
    // for its full 30-day lifetime.
    passwordChangedAt: {
      type: Date,
    },

    avatar: {
      type: String,
      default: "",
    },

    authProvider: {
      type: String,
      enum: ["local", "google", "facebook"],
      default: "local",
    },

    // ── Login OTP (second factor) — cleared as soon as it's used or expires.
    // Only the hash is stored, matching how the password itself is handled.
    otpCodeHash: {
      type: String,
    },

    otpExpiresAt: {
      type: Date,
    },

    otpAttempts: {
      type: Number,
      default: 0,
    },

    skinType: {
      type: String,
      enum: ["oily", "dry", "combination", "normal", "sensitive"],
      default: "normal",
    },

    hairType: {
      type: String,
      enum: ["straight", "wavy", "curly", "coily"],
      default: "straight",
    },

    wishlist: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Product",
      },
    ],

    savedRecommendations: [
      {
        date: {
          type: Date,
          default: Date.now,
        },

        profile: {
          type: Object,
        },

        products: [
          {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Product",
          },
        ],
      },
    ],

    isAdmin: {
      type: Boolean,
      default: false,
    },

    // ── Staff access to the admin portal. The owner is isAdmin above; "staff"
    // get the permissions in config/permissions.js. Removing access sets it
    // back to "customer" (the account itself stays).
    role: {
      type: String,
      enum: ["customer", "staff"],
      default: "customer",
    },
    staffAddedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    staffAddedAt: Date,
    // Set-password link: a staff member invited without an account (48 hours)
    // or a customer signed up at the till (7 days). Only the hash is stored.
    inviteTokenHash: String,
    inviteExpiresAt: Date,

    // Mobile number as "2348031112233" (utils/customerContact.js). Set for
    // customers signed up at the till; unique when present.
    phone: { type: String, trim: true },
    // "till" for customers signed up in the shop (their email may be a
    // stand-in until they give one), and who signed them up.
    signedUpVia: { type: String, enum: ["website", "till"] },
    signedUpBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },

    // ── Loyalty System
    loyaltyPoints: {
      type: Number,
      default: 0,
    },

    loyaltyTier: {
      type: String,
      enum: ["bronze", "silver", "gold", "platinum"],
      default: "bronze",
    },

    totalSpent: {
      type: Number,
      default: 0,
    },

    pointsHistory: [
      {
        points: Number,

        reason: String,

        type: {
          type: String,
          // "redeem": points spent on an order or shop sale.
          // "reversal": points taken back when a paid order is cancelled.
          // "returned": spent points given back when that order or sale is cancelled.
          enum: ["earn", "redeem", "reversal", "returned"],
        },

        createdAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],
    // Add inside userSchema:
    interests: [
      {
        productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product" },
        category: String,
        viewCount: { type: Number, default: 1 },
        lastViewed: { type: Date, default: Date.now },
      },
    ],
    emailPreferences: {
      marketing: { type: Boolean, default: true },
      lastSent: Date,
    },
    // My Vanity beauty profile. Every answer is optional and starts empty (unlike
    // the older skinType/hairType above, whose defaults can't be told apart from
    // a real answer). Options: server/config/beautyProfile.js.
    beautyProfile: {
      skinType: { type: String, enum: SKIN_TYPES },
      hairType: { type: String, enum: HAIR_TYPES },
      skinConcerns: { type: [{ type: String, enum: Object.keys(SKIN_CONCERNS) }], default: undefined },
      hairConcerns: { type: [{ type: String, enum: Object.keys(HAIR_CONCERNS) }], default: undefined },
      shoppingFor: { type: [{ type: String, enum: SHOPPING_FOR }], default: undefined },
      budget: { type: String, enum: BUDGETS },
      undertone: { type: String, maxlength: 60 },
      // Optional; powers the bridal countdown. Stored as midnight UTC of the day.
      weddingDate: Date,
      updatedAt: Date,
    },
  },

  { timestamps: true },
);

// Encrypt password before saving
userSchema.index({ phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: "string" } } });

userSchema.pre("save", async function (next) {
  if (!this.isModified("password")) {
    return next();
  }

  const salt = await bcrypt.genSalt(10);

  this.password = await bcrypt.hash(this.password, salt);

  // Only for an actual change, not the initial password set at registration
  // (a brand-new user has no pre-existing token that needs invalidating).
  if (!this.isNew) {
    this.passwordChangedAt = new Date();
  }

  next();
});

// Compare passwords
userSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

const User = mongoose.model("User", userSchema);

export default User;
