import crypto from "node:crypto";
import User from "../models/User.js";
import { sendEmail, emailTemplates } from "../services/emailService.js";
import { siteUrl } from "../utils/siteUrl.js";
import { isPlaceholderEmail } from "../utils/customerContact.js";
import logger from "../utils/logger.js";

// "Forgot password": emails a one-time link to choose a new password. It
// uses the same one-time link as staff invites and the till welcome email
// (inviteTokenHash, POST /api/auth/set-password), valid for an hour.

const RESET_MINUTES = 60;
const hash = (token) => crypto.createHash("sha256").update(token).digest("hex");

// The same answer whether or not the email has an account, so the form
// can't be used to find out who shops here.
export const RESET_SENT_MESSAGE = "If an account uses that email, we've sent it a link to choose a new password. Check your inbox (and spam) in the next few minutes.";

// @desc   Send a password-reset link
// @route  POST /api/auth/forgot-password   { email }  (public, rate-limited)
export const requestPasswordReset = async (req, res) => {
  const email = req.body.email;
  res.json({ message: RESET_SENT_MESSAGE });

  // After answering, so the reply takes as long whether or not the account exists.
  try {
    if (isPlaceholderEmail(email)) return;
    const user = await User.findOne({ email });
    if (!user) return;
    const token = crypto.randomBytes(32).toString("hex");
    user.inviteTokenHash = hash(token);
    user.inviteExpiresAt = new Date(Date.now() + RESET_MINUTES * 60 * 1000);
    await user.save();
    const t = emailTemplates.passwordReset(user.name, `${siteUrl()}/set-password?token=${token}&reset=1`);
    await sendEmail({ to: user.email, subject: t.subject, html: t.html });
  } catch (err) {
    logger.error({ err }, "Password reset email failed");
  }
};
