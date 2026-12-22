import express from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import nodemailer from "nodemailer";
import { createServer as createViteServer } from "vite";
import {
  UserProfile,
  Ride,
  BookingRequest,
  ChatMessage,
  ReviewRating,
  SafetyReport,
  UserBlock,
  AppNotification
} from "./src/types";

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "10mb" }));

interface StoredUser extends UserProfile {
  passwordSalt?: string;
  passwordHash?: string;
}

// Ephemeral fallback avoids hardcoded secrets when SESSION_SECRET isn't configured.
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const SESSION_COOKIE_NAME = "sawaari_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const revokedSessionHashes = new Set<string>();

// Rate limit failed login attempts per IP+email
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

let FIREBASE_WEB_API_KEY = process.env.FIREBASE_API_KEY || "";
try {
  const fbCfgPath = path.join(process.cwd(), "firebase-applet-config.json");
  if (!FIREBASE_WEB_API_KEY && fs.existsSync(fbCfgPath)) {
    const fbCfg = JSON.parse(fs.readFileSync(fbCfgPath, "utf-8"));
    if (fbCfg && typeof fbCfg.apiKey === "string") {
      FIREBASE_WEB_API_KEY = fbCfg.apiKey;
    }
  }
} catch {
  // Ignore if config file is absent
}

// In-memory store for active verification OTP codes
interface OtpStoreItem {
  otp: string;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}
const otpStore = new Map<string, OtpStoreItem>();

let cachedTransporterInfo: { transporter: any; isTest: boolean; provider: string } | null = null;

function escapeHtml(text: string): string {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseFromAddress(raw: string): { name: string; email: string } {
  const trimmed = raw.trim();
  const match = trimmed.match(/^"?([^"<]+?)"?\s*<([^>]+)>$/);
  if (match) {
    return { name: match[1].trim(), email: match[2].trim() };
  }
  return { name: "Sawaari Campus Rides", email: trimmed };
}

// Helper to validate SMTP hostname (must be a valid domain or IP, not a password or email)
function isValidSmtpHostname(host?: string): boolean {
  if (!host || typeof host !== "string") return false;
  const trimmed = host.trim();
  if (trimmed.includes("@") || trimmed.includes(" ") || trimmed.includes("/") || trimmed.length < 3) {
    return false;
  }
  if (trimmed !== "localhost" && trimmed !== "127.0.0.1" && !trimmed.includes(".")) {
    return false;
  }
  return true;
}

// Free HTTPS email delivery: Brevo (300/day free, any recipient with one verified sender)
async function sendViaBrevo(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ messageId?: string } | null> {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  if (!apiKey) return null;

  const explicitSender =
    process.env.BREVO_SENDER_EMAIL?.trim() ||
    process.env.EMAIL_FROM?.trim() ||
    process.env.SMTP_FROM?.trim() ||
    process.env.GMAIL_USER?.trim() ||
    "";
  const sender = parseFromAddress(explicitSender || "Sawaari Campus Rides <no-reply@sawaari.ac.in>");

  if (!sender.email || !sender.email.includes("@")) {
    throw new Error("BREVO_SENDER_EMAIL (or EMAIL_FROM) must be set to your verified Brevo sender email.");
  }

  const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "api-key": apiKey,
    },
    body: JSON.stringify({
      sender: { name: sender.name || "Sawaari Campus Rides", email: sender.email },
      to: [{ email: params.to }],
      subject: params.subject,
      textContent: params.text,
      htmlContent: params.html,
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    throw new Error(`Brevo API error (${resp.status}): ${body.slice(0, 200)}`);
  }

  const data: any = await resp.json().catch(() => ({}));
  return { messageId: data?.messageId };
}

// Free HTTPS email delivery: Resend (3,000/month free)
async function sendViaResend(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ messageId?: string } | null> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return null;

  const fromAddress =
    process.env.RESEND_FROM?.trim() ||
    process.env.EMAIL_FROM?.trim() ||
    process.env.SMTP_FROM?.trim() ||
    "Sawaari Campus Rides <onboarding@resend.dev>";

  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      from: fromAddress,
      to: [params.to],
      subject: params.subject,
      text: params.text,
      html: params.html,
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    throw new Error(`Resend API error (${resp.status}): ${body.slice(0, 200)}`);
  }

  const data: any = await resp.json().catch(() => ({}));
  return { messageId: data?.id };
}

function cleanEnvSecret(raw?: string): string {
  if (!raw) return "";
  return raw
    .trim()
    .replace(/^["']+|["']+$/g, "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .trim();
}

function getNormalizedGmailCreds(): { user: string; pass: string } | null {
  let user = cleanEnvSecret(process.env.GMAIL_USER);
  const rawPass = cleanEnvSecret(process.env.GMAIL_APP_PASSWORD);
  const pass = rawPass.replace(/[\s-]+/g, "");
  if (!user || !pass) return null;
  if (!user.includes("@")) {
    user = `${user}@gmail.com`;
  }
  return { user, pass };
}

function getGmailAuthHelp(user: string, pass: string): string {
  const is16Letters = /^[a-zA-Z]{16}$/.test(pass);
  if (!is16Letters) {
    return `Gmail rejected login (received ${pass.length} characters instead of a 16-letter App Password). Do not use your normal Gmail password — enable 2-Step Verification and paste a fresh 16-character Google App Password into GMAIL_APP_PASSWORD.`;
  }
  if (!user.toLowerCase().endsWith("@gmail.com") && !user.toLowerCase().endsWith("@googlemail.com")) {
    return `Gmail rejected login. Make sure GMAIL_USER is the exact full Gmail address matching the account where you generated GMAIL_APP_PASSWORD.`;
  }
  return `Gmail rejected login. Double-check that GMAIL_USER matches the exact Google account that created GMAIL_APP_PASSWORD, 2-Step Verification is ON, and try generating a fresh App Password in Secrets.`;
}

// Free Gmail SMTP delivery (500 emails/day using a Google 16-char App Password)
// Automatically retries port 587 STARTTLS if port 465 SSL is blocked or times out.
async function sendViaGmail(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ messageId?: string } | null> {
  const creds = getNormalizedGmailCreds();
  if (!creds) return null;

  const from = `"Sawaari Campus Rides" <${creds.user}>`;
  const message = {
    from,
    replyTo: creds.user,
    to: params.to,
    subject: params.subject,
    text: params.text,
    html: params.html,
  };

  const attempts = [
    { port: 465, secure: true, requireTLS: false },
    { port: 587, secure: false, requireTLS: true },
  ];

  let lastErr: any = null;
  for (const cfg of attempts) {
    try {
      const transporter = nodemailer.createTransport({
        host: "smtp.gmail.com",
        port: cfg.port,
        secure: cfg.secure,
        requireTLS: cfg.requireTLS,
        auth: { user: creds.user, pass: creds.pass },
        connectionTimeout: 8000,
        greetingTimeout: 6000,
        socketTimeout: 10000,
      });
      const info = await transporter.sendMail(message);
      return { messageId: info?.messageId };
    } catch (err: any) {
      lastErr = err;
      const msg = String(err?.message || "");
      // Auth failures (bad password / 2FA missing) won't succeed by switching ports
      if (
        msg.includes("535") ||
        msg.toLowerCase().includes("invalid login") ||
        msg.toLowerCase().includes("username and password not accepted")
      ) {
        const authErr = new Error(getGmailAuthHelp(creds.user, creds.pass));
        (authErr as any).isAuthError = true;
        throw authErr;
      }
      console.warn(`[Sawaari OTP Service] Gmail SMTP port ${cfg.port} failed (${msg}).`);
    }
  }
  throw lastErr || new Error("Gmail SMTP delivery failed.");
}

// Email delivery helper using custom SMTP or Ethereal test mailbox fallback
async function createMailTransporter() {
  if (cachedTransporterInfo) {
    return cachedTransporterInfo;
  }

  // Option B: Generic SMTP configuration
  const rawHost = process.env.SMTP_HOST;
  const rawPort = process.env.SMTP_PORT;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  const port = parseInt(rawPort || "587", 10);
  const isValidPort = !isNaN(port) && port > 0 && port < 65536;
  const isValidHost = isValidSmtpHostname(rawHost);

  if (isValidHost && isValidPort && user && pass) {
    console.log(`[Sawaari OTP Service] Initializing configured SMTP transporter (${rawHost?.trim()}:${port})...`);
    cachedTransporterInfo = {
      transporter: nodemailer.createTransport({
        host: rawHost?.trim(),
        port,
        secure: port === 465,
        auth: { user: user.trim(), pass: pass.trim() },
        connectionTimeout: 8000,
        greetingTimeout: 6000,
        socketTimeout: 10000,
      }),
      isTest: false,
      provider: "smtp",
    };
    return cachedTransporterInfo;
  }

  if (rawHost && !isValidHost) {
    console.warn(`[Sawaari OTP Service] Notice: SMTP_HOST "${rawHost}" is not a valid hostname. Defaulting to test mailbox.`);
  }

  // Built-in zero-config Ethereal test inbox for dev/preview
  try {
    const testAccount = await Promise.race([
      nodemailer.createTestAccount(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Test account timeout")), 4000)),
    ]);
    cachedTransporterInfo = {
      transporter: nodemailer.createTransport({
        host: "smtp.ethereal.email",
        port: 587,
        secure: false,
        auth: {
          user: testAccount.user,
          pass: testAccount.pass,
        },
      }),
      isTest: true,
      provider: "ethereal",
    };
    return cachedTransporterInfo;
  } catch {
    cachedTransporterInfo = {
      transporter: nodemailer.createTransport({ jsonTransport: true }),
      isTest: true,
      provider: "json",
    };
    return cachedTransporterInfo;
  }
}

async function sendStudentEmailOtp(
  email: string,
  otp: string
): Promise<{
  success: boolean;
  previewUrl?: string;
  messageId?: string;
  isFallback?: boolean;
  provider?: string;
  smtpNotice?: string;
  error?: string;
}> {
  const safeEmail = escapeHtml(email);
  const safeOtp = escapeHtml(otp);
  const subject = `Your Sawaari Campus Verification Code: ${otp}`;
  const textContent = `Your Sawaari verification code is ${otp}. It is valid for 10 minutes and intended strictly for ${email}. Do not share this code with anyone.`;

  const htmlContent = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 20px; background-color: #ffffff; color: #1e293b;">
      <div style="text-align: center; margin-bottom: 24px;">
        <div style="display: inline-block; width: 60px; height: 60px; line-height: 60px; border-radius: 18px; background-color: #faf5ea; border: 2px solid #e5decb; font-size: 30px;">🛵</div>
        <h1 style="color: #0f4b48; font-size: 24px; font-weight: 900; margin: 12px 0 2px; letter-spacing: 2px; text-transform: uppercase;">Sawaari</h1>
        <p style="color: #0d9488; font-size: 12px; font-weight: 700; margin: 0; text-transform: uppercase; letter-spacing: 0.5px;">Campus Rides, Shared Safely</p>
      </div>

      <div style="background: linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%); border-radius: 16px; padding: 24px; text-align: center; margin-bottom: 20px; border: 1px solid #e2e8f0;">
        <p style="color: #475569; font-size: 14px; font-weight: 600; margin: 0 0 14px;">Password Reset &amp; Verification Code</p>
        <div style="display: inline-block; font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: 34px; font-weight: 900; letter-spacing: 8px; color: #0f4b48; background: #ffffff; padding: 14px 28px; border-radius: 14px; border: 2px solid #0d9488;">
          ${safeOtp}
        </div>
        <p style="color: #64748b; font-size: 12px; margin: 14px 0 0;">
          Valid for <b>10 minutes</b>. Intended strictly for <b>${safeEmail}</b>.
        </p>
      </div>

      <div style="background-color: #fef3c7; border: 1px solid #fde68a; border-radius: 12px; padding: 12px; margin-bottom: 20px; font-size: 12px; color: #92400e; line-height: 1.5;">
        <b>Campus Safety Notice:</b> Do not share this code with anyone. Sawaari will never ask for your verification code over phone or chat.
      </div>

      <div style="border-top: 1px solid #e2e8f0; padding-top: 16px; text-align: center; color: #94a3b8; font-size: 11px;">
        © ${new Date().getFullYear()} Sawaari • Sharda University, Agra
      </div>
    </div>
  `;

  // 1. Try Gmail SMTP first when GMAIL_USER + GMAIL_APP_PASSWORD are set (500 free emails/day)
  if (getNormalizedGmailCreds()) {
    try {
      const gmailRes = await sendViaGmail({ to: email, subject, text: textContent, html: htmlContent });
      if (gmailRes) {
        console.log(`[Sawaari OTP Service] Sent OTP to ${email} via Gmail SMTP.`);
        return { success: true, messageId: gmailRes.messageId, isFallback: false, provider: "gmail" };
      }
    } catch (err: any) {
      const friendlyMsg =
        err?.message ||
        "Gmail could not send the code. Check GMAIL_USER and your 16-character GMAIL_APP_PASSWORD in Secrets.";
      console.warn(`[Sawaari OTP Service] Gmail delivery failed: ${friendlyMsg}`);
      return {
        success: false,
        isFallback: false,
        provider: "gmail",
        smtpNotice: friendlyMsg,
        error: friendlyMsg,
      };
    }
  }

  // 2. Try Brevo HTTPS API (free 300 emails/day, sends to any email with one verified sender)
  if (process.env.BREVO_API_KEY?.trim()) {
    try {
      const brevoRes = await sendViaBrevo({ to: email, subject, text: textContent, html: htmlContent });
      if (brevoRes) {
        console.log(`[Sawaari OTP Service] Sent OTP to ${email} via Brevo.`);
        return { success: true, messageId: brevoRes.messageId, isFallback: false, provider: "brevo" };
      }
    } catch (err: any) {
      console.warn(`[Sawaari OTP Service] Brevo delivery failed (${err?.message || err}). Trying next provider.`);
    }
  }

  // 3. Try Resend HTTPS API (free 3,000 emails/month)
  if (process.env.RESEND_API_KEY?.trim()) {
    try {
      const resendRes = await sendViaResend({ to: email, subject, text: textContent, html: htmlContent });
      if (resendRes) {
        console.log(`[Sawaari OTP Service] Sent OTP to ${email} via Resend.`);
        return { success: true, messageId: resendRes.messageId, isFallback: false, provider: "resend" };
      }
    } catch (err: any) {
      console.warn(`[Sawaari OTP Service] Resend delivery failed (${err?.message || err}). Trying next provider.`);
    }
  }

  // 4. Try Custom SMTP / Ethereal preview fallback
  const fromAddress =
    process.env.EMAIL_FROM?.trim() ||
    process.env.SMTP_FROM?.trim() ||
    '"Sawaari Campus Rides" <no-reply@sawaari.ac.in>';

  try {
    const { transporter, isTest, provider } = await createMailTransporter();

    const info = await transporter.sendMail({
      from: fromAddress,
      to: email,
      subject,
      text: textContent,
      html: htmlContent,
    });

    if (!isTest) {
      console.log(`[Sawaari OTP Service] Sent OTP to ${email} via ${provider}.`);
      return { success: true, messageId: info?.messageId, isFallback: false, provider };
    }

    let previewUrl: string | undefined = undefined;
    const testUrl = nodemailer.getTestMessageUrl(info);
    if (testUrl && testUrl.startsWith("https://")) {
      previewUrl = testUrl;
      console.log(`[Sawaari OTP Service] Preview inbox URL for ${email}: ${previewUrl}`);
    }

    return {
      success: true,
      previewUrl,
      messageId: info?.messageId,
      isFallback: true,
      provider,
      smtpNotice:
        "Using built-in test email inbox because Gmail is not connected yet. Add GMAIL_USER and GMAIL_APP_PASSWORD in Secrets to send OTPs to real student inboxes.",
    };
  } catch (err: any) {
    console.warn(`[Sawaari OTP Service] SMTP delivery failed (${err?.message || err}).`);
    cachedTransporterInfo = null;

    return {
      success: false,
      isFallback: true,
      provider: "none",
      smtpNotice:
        "Could not deliver email right now. Please try again in a moment or verify GMAIL_USER and GMAIL_APP_PASSWORD in Secrets.",
      error: err?.message || "Email delivery failed",
    };
  }
}

const DATA_DIR = path.join(process.cwd(), "data");
const DB_FILE = path.join(DATA_DIR, "sawaari_db.json");

interface DatabaseSchema {
  users: StoredUser[];
  rides: Ride[];
  bookings: BookingRequest[];
  messages: ChatMessage[];
  ratings: ReviewRating[];
  reports: SafetyReport[];
  blocks: UserBlock[];
  notifications: AppNotification[];
}

const TEST_USER_IDS = new Set(["usr_ananya", "usr_rohan", "usr_prof_vikram", "usr_sneha"]);
const TEST_RIDE_IDS = new Set([
  "ride_sharda_prof_01",
  "ride_sharda_sneha_02",
  "ride_sharda_rohan_03",
  "ride_sharda_ananya_04",
]);

function getInitialDb(): DatabaseSchema {
  const users: UserProfile[] = [
    {
      id: "usr_poupc0i",
      email: "nikhilsingh.cse2024@agra.sharda.ac.in",
      name: "Nikhil Singh",
      role: "student",
      phone: "+91 9217415104",
      phoneVerified: true,
      emailVerified: true,
      idVerified: true,
      govIdUploaded: true,
      gender: "male",
      branch: "Computer Science & Engineering",
      year: "3rd Year",
      avatarUrl: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150&auto=format&fit=crop&q=80",
      rating: 5.0,
      ratingCount: 0,
      completedRidesCount: 0,
      upiId: "nikhilll88@ptyes",
      createdAt: "2026-09-09T17:46:28.397Z",
    }
  ];

  return {
    users,
    rides: [],
    bookings: [],
    messages: [],
    ratings: [],
    reports: [],
    blocks: [],
    notifications: [],
  };
}

// Recalculate user rating, review count, and completed rides accurately
function recalculateUserStats(db: DatabaseSchema, userId: string) {
  if (!db || !Array.isArray(db.users)) return null;
  const user = db.users.find((u) => u.id === userId);
  if (!user) return null;

  // 1. Total Reviews & Average Rating calculation
  const userRatings = Array.isArray(db.ratings) ? db.ratings.filter((r) => r.toUserId === userId) : [];
  user.ratingCount = userRatings.length;
  if (userRatings.length === 0) {
    user.rating = 5.0; // Baseline rating before reviews
  } else {
    const sum = userRatings.reduce((acc, curr) => acc + curr.stars, 0);
    user.rating = Number((sum / userRatings.length).toFixed(1));
  }

  // 2. Completed Rides calculation
  if (!user.completedRideIds) user.completedRideIds = [];
  const driverCompletedRides = Array.isArray(db.rides)
    ? db.rides.filter((r) => r.driverId === userId && r.status === "completed").length
    : 0;
  const passengerCompletedRides = Array.isArray(db.bookings) && Array.isArray(db.rides)
    ? db.bookings.filter(
        (b) => b.passengerId === userId && b.status === "accepted" && db.rides.some((r) => r.id === b.rideId && r.status === "completed")
      ).length
    : 0;
  const actualCompleted = driverCompletedRides + passengerCompletedRides;
  user.completedRidesCount = Math.max(user.completedRidesCount || 0, actualCompleted, user.completedRideIds.length);

  // 3. Keep embedded driver snapshots in all rides updated
  if (Array.isArray(db.rides)) {
    db.rides.forEach((r) => {
      if (r.driverId === userId) {
        r.driver = toPublicUser(user);
      }
    });
  }

  // 4. Keep embedded passenger snapshots in bookings updated
  if (Array.isArray(db.bookings)) {
    db.bookings.forEach((b) => {
      if (b.passengerId === userId) {
        b.passenger = toPublicUser(user);
      }
    });
  }

  return user;
}

// Mark ride as completed and increment completed rides count for driver and confirmed passengers
function completeRide(db: DatabaseSchema, rideId: string): boolean {
  if (!db || !Array.isArray(db.rides)) return false;
  const ride = db.rides.find((r) => r.id === rideId);
  if (!ride) return false;
  const wasAlreadyCompleted = ride.status === "completed";
  ride.status = "completed";

  const driver = db.users.find((u) => u.id === ride.driverId);
  if (driver) {
    if (!driver.completedRideIds) driver.completedRideIds = [];
    if (!driver.completedRideIds.includes(rideId)) {
      driver.completedRideIds.push(rideId);
      driver.completedRidesCount = (driver.completedRidesCount || 0) + 1;
    }
  }

  const acceptedBookings = Array.isArray(db.bookings)
    ? db.bookings.filter((b) => b.rideId === rideId && b.status === "accepted")
    : [];

  acceptedBookings.forEach((b) => {
    const passenger = db.users.find((u) => u.id === b.passengerId);
    if (passenger) {
      if (!passenger.completedRideIds) passenger.completedRideIds = [];
      if (!passenger.completedRideIds.includes(rideId)) {
        passenger.completedRideIds.push(rideId);
        passenger.completedRidesCount = (passenger.completedRidesCount || 0) + 1;
      }
    }

    // Send rating prompt notification to passenger if not already sent
    if (!Array.isArray(db.notifications)) db.notifications = [];
    const alreadyNotified = db.notifications.some(
      (n) => n.userId === b.passengerId && n.rideId === rideId && n.type === "ride_completed"
    );
    if (!alreadyNotified) {
      db.notifications.unshift({
        id: "notif_" + Math.random().toString(36).substring(2, 9),
        userId: b.passengerId,
        type: "ride_completed",
        title: "Ride Completed! Rate your driver ⭐",
        body: `Your ride with ${driver?.name || "the driver"} has concluded. Leave an honest rating & review!`,
        rideId,
        read: false,
        createdAt: new Date().toISOString(),
      });
    }
  });

  // Send rating prompt notification to driver if not already sent
  if (acceptedBookings.length > 0) {
    if (!Array.isArray(db.notifications)) db.notifications = [];
    const alreadyNotifiedDriver = db.notifications.some(
      (n) => n.userId === ride.driverId && n.rideId === rideId && n.type === "ride_completed"
    );
    if (!alreadyNotifiedDriver) {
      db.notifications.unshift({
        id: "notif_" + Math.random().toString(36).substring(2, 9),
        userId: ride.driverId,
        type: "ride_completed",
        title: "Ride Completed! Rate your passengers ⭐",
        body: `Your ride has concluded with ${acceptedBookings.length} passenger(s). Share your peer feedback!`,
        rideId,
        read: false,
        createdAt: new Date().toISOString(),
      });
    }
  }

  // Recalculate stats for driver and all passengers
  recalculateUserStats(db, ride.driverId);
  acceptedBookings.forEach((b) => recalculateUserStats(db, b.passengerId));

  return !wasAlreadyCompleted;
}

// Check for rides departing within 15 minutes and create reminders
function checkDepartureReminders(db: DatabaseSchema): boolean {
  const now = Date.now();
  const fifteenMinutesMs = 15 * 60 * 1000;
  let modified = false;
  if (!db || !Array.isArray(db.rides) || !Array.isArray(db.notifications)) return false;

  for (const ride of db.rides) {
    if (ride.status !== "upcoming" && ride.status !== "full") continue;
    const depTime = new Date(ride.departureTime).getTime();
    const diff = depTime - now;

    // Within 15 minutes before departure
    if (diff > 0 && diff <= fifteenMinutesMs) {
      const timeStr = new Date(ride.departureTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

      // 1. Driver reminder
      const driverAlreadyNotified = db.notifications.some(
        (n) => n.userId === ride.driverId && n.rideId === ride.id && n.type === "departure_reminder_15m"
      );
      if (!driverAlreadyNotified) {
        db.notifications.unshift({
          id: "notif_" + Math.random().toString(36).substring(2, 9),
          userId: ride.driverId,
          type: "departure_reminder_15m",
          title: "⏰ Ride Departing in 15 Minutes!",
          body: `Your scheduled ride from ${ride.fromLocation.name} to ${ride.toLocation.name} departs at ${timeStr}. Please prepare your vehicle!`,
          rideId: ride.id,
          read: false,
          createdAt: new Date().toISOString(),
        });
        modified = true;
      }

      // 2. Accepted passengers reminder
      const acceptedBookings = db.bookings.filter((b) => b.rideId === ride.id && b.status === "accepted");
      for (const b of acceptedBookings) {
        const passengerAlreadyNotified = db.notifications.some(
          (n) => n.userId === b.passengerId && n.rideId === ride.id && n.type === "departure_reminder_15m"
        );
        if (!passengerAlreadyNotified) {
          db.notifications.unshift({
            id: "notif_" + Math.random().toString(36).substring(2, 9),
            userId: b.passengerId,
            type: "departure_reminder_15m",
            title: "⏰ Ride Departing in 15 Minutes!",
            body: `Your ride with ${ride.driver.name} to ${ride.toLocation.name} departs at ${timeStr}. Head to pickup at ${ride.fromLocation.name}!`,
            rideId: ride.id,
            read: false,
            createdAt: new Date().toISOString(),
          });
          modified = true;
        }
      }
    }
  }

  return modified;
}

// Ensure realistic campus seed rides are available if no active rides exist
function ensureSeedRides(_db: DatabaseSchema): boolean {
  return false;
}

// Sync ride reminders and manage ride lifecycle.
// The ride should be visible until the ride is completed.
// We do NOT auto-complete rides at departure time.
// Only after 24 hours of abandonment without driver action do we transition to completed.
function syncRideStatuses(db: DatabaseSchema): boolean {
  const now = Date.now();
  let modified = false;
  if (!db || !Array.isArray(db.rides)) return false;

  const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000;
  for (const r of db.rides) {
    const depTime = new Date(r.departureTime).getTime();
    if ((r.status === "upcoming" || r.status === "full" || r.status === "in-progress") && !isNaN(depTime) && (now - depTime) > TWENTY_FOUR_HOURS) {
      completeRide(db, r.id);
      modified = true;
    }
  }

  const reminderModified = checkDepartureReminders(db);
  if (reminderModified) modified = true;

  if (modified) {
    saveDb(db);
  }
  return modified;
}

function loadDb(): DatabaseSchema {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(DB_FILE)) {
      const initial = getInitialDb();
      ensureSeedRides(initial);
      fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2));
      return initial;
    }
    const raw = fs.readFileSync(DB_FILE, "utf-8");
    const db: DatabaseSchema = JSON.parse(raw);

    let needsSave = false;

    // Purge test accounts, preserve all real users
    if (Array.isArray(db.users)) {
      const origCount = db.users.length;
      db.users = db.users.filter((u) => !TEST_USER_IDS.has(u.id));
      if (db.users.length !== origCount) needsSave = true;
    }

    // Purge test rides, preserve all real user published rides
    if (Array.isArray(db.rides)) {
      const sampleIds = new Set([
        "ride_activa_01",
        "ride_car_02",
        "ride_bike_03",
        "ride_past_04",
        "ride_sharda_prof_01",
        "ride_sharda_sneha_02",
        "ride_sharda_rohan_03",
        "ride_sharda_ananya_04",
      ]);
      const origCount = db.rides.length;
      db.rides = db.rides.filter((r) => !sampleIds.has(r.id) && !TEST_USER_IDS.has(r.driverId));
      if (db.rides.length !== origCount) needsSave = true;
    }
    if (Array.isArray(db.bookings)) {
      const origCount = db.bookings.length;
      db.bookings = db.bookings.filter(
        (b) => !b.id.startsWith("bk_seed_") && !TEST_USER_IDS.has(b.passengerId) && !TEST_RIDE_IDS.has(b.rideId)
      );
      if (db.bookings.length !== origCount) needsSave = true;
    }
    if (Array.isArray(db.messages)) {
      const origCount = db.messages.length;
      db.messages = db.messages.filter(
        (m) =>
          !m.id.startsWith("msg_01") &&
          !m.id.startsWith("msg_02") &&
          !TEST_USER_IDS.has(m.senderId) &&
          !TEST_USER_IDS.has(m.receiverId)
      );
      if (db.messages.length !== origCount) needsSave = true;
    }
    if (Array.isArray(db.ratings)) {
      const origCount = db.ratings.length;
      db.ratings = db.ratings.filter(
        (rt) => !rt.id.startsWith("rt_01") && !TEST_USER_IDS.has(rt.fromUserId) && !TEST_USER_IDS.has(rt.toUserId)
      );
      if (db.ratings.length !== origCount) needsSave = true;
    }
    if (Array.isArray(db.blocks)) {
      const origCount = db.blocks.length;
      db.blocks = db.blocks.filter(
        (b) => !TEST_USER_IDS.has(b.blockerId) && !TEST_USER_IDS.has(b.blockedUserId)
      );
      if (db.blocks.length !== origCount) needsSave = true;
    }
    if (Array.isArray(db.notifications)) {
      const origCount = db.notifications.length;
      db.notifications = db.notifications.filter(
        (n) => !n.id.startsWith("notif_01") && !n.id.startsWith("notif_02") && !TEST_USER_IDS.has(n.userId)
      );
      if (db.notifications.length !== origCount) needsSave = true;
    }

    if (needsSave) {
      saveDb(db);
    }

    return db;
  } catch (err) {
    console.error("Error reading database file, falling back to seed:", err);
    return getInitialDb();
  }
}

function saveDb(data: DatabaseSchema) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
  } catch (err) {
    console.error("Error writing database file:", err);
  }
}

// Ensure DB is initialized
loadDb();

export function isCollegeEmail(email: string): boolean {
  if (!email || typeof email !== "string") return false;
  const clean = email.trim().toLowerCase();
  return (
    clean.endsWith("@agra.sharda.ac.in") ||
    clean.endsWith("@sharda.ac.in") ||
    clean.endsWith(".sharda.ac.in") ||
    clean.endsWith("@ug.sharda.ac.in") ||
    clean === "mr.nikhil0988@gmail.com"
  );
}

function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return { salt, hash };
}

function verifyPassword(password: string, salt?: string, storedHash?: string): boolean {
  if (!salt || !storedHash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(storedHash, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a), "utf-8");
  const bufB = Buffer.from(String(b), "utf-8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function toPublicUser(user: StoredUser): UserProfile {
  const { passwordSalt: _s, passwordHash: _h, ...safe } = user;
  return safe;
}

function toDirectoryUser(user: StoredUser) {
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    gender: user.gender,
    branch: user.branch,
    year: user.year,
    department: user.department,
    avatarUrl: user.avatarUrl,
    rating: user.rating,
    ratingCount: user.ratingCount,
    completedRidesCount: user.completedRidesCount,
    emailVerified: user.emailVerified,
    idVerified: user.idVerified,
    phoneVerified: user.phoneVerified,
    govIdUploaded: user.govIdUploaded,
    createdAt: user.createdAt,
  };
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function createSessionToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: Date.now() + SESSION_TTL_MS, n: crypto.randomBytes(8).toString("hex") }),
    "utf-8"
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function tokenHash(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function verifySessionToken(token?: string): string | null {
  if (!token || typeof token !== "string") return null;
  if (revokedSessionHashes.has(tokenHash(token))) return null;
  const dotIdx = token.indexOf(".");
  if (dotIdx === -1) return null;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payload || !sig) return null;
  const expectedSig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  if (!timingSafeStringEqual(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8"));
    if (!parsed?.uid || typeof parsed.uid !== "string" || typeof parsed.exp !== "number") return null;
    if (Date.now() > parsed.exp) return null;
    return parsed.uid;
  } catch {
    return null;
  }
}

function getRawSessionToken(req: express.Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[SESSION_COOKIE_NAME];
}

function getSessionUserId(req: express.Request): string | null {
  const token = getRawSessionToken(req);
  return verifySessionToken(token);
}

function isHttpsRequest(req: express.Request): boolean {
  const proto = req.headers["x-forwarded-proto"];
  if (typeof proto === "string" && proto.split(",")[0].trim() === "https") return true;
  return !!req.secure;
}

function setSessionCookie(req: express.Request, res: express.Response, userId: string): string {
  const token = createSessionToken(userId);
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const secure = isHttpsRequest(req);
  // SameSite=None; Secure; Partitioned works cleanly in HTTPS APKs, WebViews, and cross-site iframes.
  // Plain HTTP localhost falls back to SameSite=Lax so local testing works as well.
  const attrs = secure
    ? `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`
    : `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Lax`;
  res.setHeader("Set-Cookie", attrs);
  return token;
}

function clearSessionCookie(req: express.Request, res: express.Response): void {
  const existing = getRawSessionToken(req);
  if (existing) {
    revokedSessionHashes.add(tokenHash(existing));
  }
  const secure = isHttpsRequest(req);
  const attrs = secure
    ? `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
    : `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
  res.setHeader("Set-Cookie", attrs);
}

function verifyCsrfForCookieMutation(req: express.Request): boolean {
  // Non-cookie Authorization Bearer requests are not susceptible to cookie CSRF.
  if (req.headers.authorization?.startsWith("Bearer ")) return true;
  if (req.headers["x-requested-with"] === "SawaariApp") return true;
  const origin = req.headers.origin;
  const host = (req.headers["x-forwarded-host"] || req.headers.host || "").toString().split(",")[0].trim();
  if (typeof origin === "string" && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return true;
    } catch {
      return false;
    }
  }
  return false;
}

async function verifyFirebaseIdToken(idToken: string): Promise<{ uid: string; email: string; name?: string } | null> {
  if (!idToken || typeof idToken !== "string" || !FIREBASE_WEB_API_KEY) return null;
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data: any = await resp.json();
    const user = data?.users?.[0];
    if (!user?.localId || !user?.email) return null;
    return {
      uid: String(user.localId),
      email: String(user.email).trim().toLowerCase(),
      name: typeof user.displayName === "string" ? user.displayName : undefined,
    };
  } catch {
    return null;
  }
}

function findUserByEmail(db: DatabaseSchema, email: string): StoredUser | undefined {
  if (!email || !db || !Array.isArray(db.users)) return undefined;
  const cleanEmail = email.trim().toLowerCase();
  if (!isCollegeEmail(cleanEmail)) return undefined;
  return db.users.find((u) => u.email.toLowerCase() === cleanEmail);
}

function sanitizeValidId(candidate: unknown): string | null {
  if (typeof candidate !== "string") return null;
  const trimmed = candidate.trim();
  if (/^[a-zA-Z0-9_-]{4,64}$/.test(trimmed)) return trimmed;
  return null;
}

// -------------------------------------------------------------
// REST API ROUTES
// -------------------------------------------------------------

// 1. Health check
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", app: "Sawaari", campus: "Sharda University, Agra" });
});

// Session check (used by browser & Median.co APK on startup)
app.get("/api/auth/me", (req, res) => {
  const userId = getSessionUserId(req);
  if (!userId) {
    return res.status(401).json({ error: "Not authenticated" });
  }
  const db = loadDb();
  const user = db.users.find((u) => u.id === userId);
  if (!user) {
    clearSessionCookie(req, res);
    return res.status(401).json({ error: "Session user not found" });
  }
  return res.json({ success: true, user: toPublicUser(user) });
});

// Logout & clear session cookie
app.post("/api/auth/logout", (req, res) => {
  clearSessionCookie(req, res);
  return res.json({ success: true });
});

// Direct campus login with scrypt password verification
app.post("/api/auth/login", (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || typeof email !== "string") {
      return res.status(400).json({ error: "Campus email address is required" });
    }
    if (!password || typeof password !== "string" || password.length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters" });
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!isCollegeEmail(cleanEmail)) {
      return res.status(403).json({
        error: "No access other than college domain mail. Sawaari is strictly reserved for Sharda University (@agra.sharda.ac.in).",
      });
    }

    const rateKey = `${req.ip || "local"}:${cleanEmail}`;
    const now = Date.now();
    const attemptInfo = loginAttempts.get(rateKey);
    if (attemptInfo && now < attemptInfo.resetAt && attemptInfo.count >= 10) {
      return res.status(429).json({
        error: "Too many failed sign-in attempts. Please wait a few minutes and try again.",
      });
    }

    const db = loadDb();
    const existingUser = findUserByEmail(db, cleanEmail);
    if (!existingUser) {
      return res.status(404).json({
        error: "No account found with this email. Please switch to 'Create Account' to register.",
      });
    }

    // Legacy accounts created before password hashing must set a password via email OTP first
    if (!existingUser.passwordHash || !existingUser.passwordSalt) {
      return res.status(409).json({
        needsPasswordSetup: true,
        email: existingUser.email,
        error: "Please set a password for your existing account using email verification to continue.",
      });
    }

    if (!verifyPassword(password, existingUser.passwordSalt, existingUser.passwordHash)) {
      const nextCount = attemptInfo && now < attemptInfo.resetAt ? attemptInfo.count + 1 : 1;
      loginAttempts.set(rateKey, { count: nextCount, resetAt: now + 5 * 60 * 1000 });
      return res.status(401).json({
        error: "Invalid email or password. Please check your credentials and try again.",
      });
    }

    loginAttempts.delete(rateKey);
    setSessionCookie(req, res, existingUser.id);
    return res.json({
      success: true,
      user: toPublicUser(existingUser),
      message: `Welcome back, ${existingUser.name}!`,
    });
  } catch (err: any) {
    console.error("Error in /api/auth/login:", err);
    return res.status(500).json({ error: "Failed to process sign in." });
  }
});

// Register new campus account with scrypt password hashing (works natively in Median.co APKs)
app.post("/api/auth/register", (req, res) => {
  try {
    const {
      id,
      email,
      password,
      name,
      role,
      phone,
      gender,
      branch,
      year,
      department,
      govIdUploaded,
      upiId,
    } = req.body || {};

    if (!email || typeof email !== "string") {
      return res.status(400).json({ error: "Campus email address is required" });
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!isCollegeEmail(cleanEmail)) {
      return res.status(403).json({
        error: "No access other than college domain mail. Sawaari registration is strictly reserved for Sharda University (@agra.sharda.ac.in).",
      });
    }

    if (!password || typeof password !== "string" || password.length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters" });
    }
    if (!name || typeof name !== "string" || name.trim().length < 3 || name.trim().length > 100) {
      return res.status(400).json({ error: "Please enter your official verified full name (3–100 characters)" });
    }
    if (!phone || typeof phone !== "string" || phone.replace(/\D/g, "").length < 10) {
      return res.status(400).json({ error: "Please enter a valid 10-digit mobile number" });
    }

    const db = loadDb();
    if (findUserByEmail(db, cleanEmail)) {
      return res.status(409).json({
        error: "An account with this email already exists. Please switch to 'Sign In'.",
      });
    }

    const requestedId = sanitizeValidId(id);
    const newId =
      requestedId && !db.users.some((u) => u.id === requestedId)
        ? requestedId
        : "usr_" + crypto.randomBytes(6).toString("hex");

    const { salt, hash } = hashPassword(password);
    const finalRole = role === "teacher" ? "teacher" : "student";
    const finalGender = gender === "female" ? "female" : gender === "other" ? "other" : "male";
    const finalUpi =
      upiId && typeof upiId === "string" && upiId.trim().includes("@")
        ? upiId.trim()
        : cleanEmail.split("@")[0] + "@okaxis";

    const newUser: StoredUser = {
      id: newId,
      email: cleanEmail,
      name: name.trim(),
      role: finalRole,
      phone: phone.trim(),
      phoneVerified: true,
      emailVerified: true,
      idVerified: true,
      govIdUploaded: Boolean(govIdUploaded),
      gender: finalGender,
      branch: finalRole === "student" ? (typeof branch === "string" && branch.trim() ? branch.trim() : "Computer Science & Engineering") : "",
      year: finalRole === "student" ? (typeof year === "string" && year.trim() ? year.trim() : "1st Year") : "",
      department: finalRole === "teacher" ? (typeof department === "string" && department.trim() ? department.trim() : "Engineering & Technology") : "",
      avatarUrl:
        finalGender === "female"
          ? "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&auto=format&fit=crop&q=80"
          : "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&auto=format&fit=crop&q=80",
      rating: 5.0,
      ratingCount: 0,
      completedRidesCount: 0,
      upiId: finalUpi,
      createdAt: new Date().toISOString(),
      passwordSalt: salt,
      passwordHash: hash,
    };

    db.users.push(newUser);
    saveDb(db);
    setSessionCookie(req, res, newUser.id);

    return res.status(201).json({
      success: true,
      user: toPublicUser(newUser),
      message: "Verified college account created successfully!",
    });
  } catch (err: any) {
    console.error("Error in /api/auth/register:", err);
    return res.status(500).json({ error: "Failed to create account." });
  }
});

// Verify Firebase Google ID token (browser popup or Median native Social Login) and issue server session cookie
app.post("/api/auth/google-sync", async (req, res) => {
  try {
    const { idToken } = req.body || {};
    if (!idToken || typeof idToken !== "string") {
      return res.status(400).json({ error: "Google sign-in token is required" });
    }

    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified) {
      return res.status(401).json({ error: "Unable to verify Google sign-in token. Please try again." });
    }

    if (!isCollegeEmail(verified.email)) {
      return res.status(403).json({
        error: "Access restricted: Only verified Sharda University accounts (@agra.sharda.ac.in, @sharda.ac.in) are permitted.",
      });
    }

    const db = loadDb();
    const existing = findUserByEmail(db, verified.email) || db.users.find((u) => u.id === verified.uid);
    if (existing) {
      setSessionCookie(req, res, existing.id);
      return res.json({
        success: true,
        user: toPublicUser(existing),
        verifiedUid: verified.uid,
        verifiedEmail: verified.email,
      });
    }

    return res.json({
      success: true,
      user: null,
      needsProfile: true,
      verifiedUid: verified.uid,
      verifiedEmail: verified.email,
      verifiedName: verified.name || "",
    });
  } catch (err: any) {
    console.error("Error in /api/auth/google-sync:", err);
    return res.status(500).json({ error: "Failed to verify Google sign-in." });
  }
});

// 2. Auth: Send Real Email OTP to Student (for password setup / reset or email verification)
app.post("/api/auth/send-otp", async (req, res) => {
  try {
    const { email } = req.body || {};
    if (!email || typeof email !== "string") {
      return res.status(400).json({ error: "Student email address is required" });
    }

    const cleanEmail = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      return res.status(400).json({ error: "Please provide a valid email format" });
    }

    if (!isCollegeEmail(cleanEmail)) {
      return res.status(403).json({
        error: "No access other than college domain mail. Sawaari is strictly reserved for Sharda University (@agra.sharda.ac.in).",
      });
    }

    // Cooldown check: 20 seconds between sends
    const now = Date.now();
    const existingRecord = otpStore.get(cleanEmail);
    if (existingRecord && now - existingRecord.lastSentAt < 20000) {
      const waitSeconds = Math.ceil((20000 - (now - existingRecord.lastSentAt)) / 1000);
      return res.status(429).json({
        error: `Please wait ${waitSeconds}s before requesting another OTP.`,
      });
    }

    // CSPRNG 6-digit OTP
    const otp = crypto.randomInt(100000, 1000000).toString();
    otpStore.set(cleanEmail, {
      otp,
      expiresAt: now + 10 * 60 * 1000,
      attempts: 0,
      lastSentAt: now,
    });

    const emailResult = await sendStudentEmailOtp(cleanEmail, otp);

    const db = loadDb();
    const existingUser = findUserByEmail(db, cleanEmail);

    const isDev = process.env.NODE_ENV !== "production";
    if (!emailResult.success) {
      otpStore.delete(cleanEmail);
      return res.status(503).json({
        error: emailResult.smtpNotice || "Email delivery is temporarily unavailable. Please try again later.",
      });
    }
    if (emailResult.isFallback && !isDev) {
      otpStore.delete(cleanEmail);
      return res.status(503).json({
        error:
          "Live email delivery is not configured yet. Please add GMAIL_USER and GMAIL_APP_PASSWORD in Secrets.",
      });
    }

    const responsePayload: Record<string, any> = {
      success: true,
      message: emailResult.isFallback
        ? `Verification code generated for ${cleanEmail} (test inbox preview mode).`
        : `Verification code sent to ${cleanEmail}. Please check your inbox (and Spam/Junk folder).`,
      email: cleanEmail,
      isExistingUser: !!existingUser,
      isFallback: !!emailResult.isFallback,
      expiresInMinutes: 10,
    };

    // Never expose OTP codes in API responses when real email delivery succeeds or in production.
    if (emailResult.isFallback && isDev) {
      responsePayload.previewUrl = emailResult.previewUrl;
      responsePayload.smtpNotice = emailResult.smtpNotice;
      responsePayload.devFallbackCode = otp;
    }

    return res.json(responsePayload);
  } catch (err: any) {
    console.error("Error in /api/auth/send-otp:", err);
    return res.status(500).json({ error: "Failed to send OTP email. Please try again." });
  }
});

// Set or reset password for an existing account after OTP verification
app.post("/api/auth/set-password", (req, res) => {
  try {
    const { email, otp, newPassword } = req.body || {};
    if (!email || typeof email !== "string" || !otp || !newPassword || typeof newPassword !== "string") {
      return res.status(400).json({ error: "Email, verification code, and new password are required." });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters." });
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!isCollegeEmail(cleanEmail)) {
      return res.status(403).json({
        error: "No access other than college domain mail. Sawaari is strictly reserved for Sharda University (@agra.sharda.ac.in).",
      });
    }

    const record = otpStore.get(cleanEmail);
    if (!record) {
      return res.status(400).json({
        error: "No active verification code found. Please tap 'Send Code' first.",
      });
    }
    if (Date.now() > record.expiresAt) {
      otpStore.delete(cleanEmail);
      return res.status(400).json({
        error: "This verification code has expired. Please request a new one.",
      });
    }
    if (record.attempts >= 5) {
      otpStore.delete(cleanEmail);
      return res.status(429).json({
        error: "Too many failed attempts. Please request a new verification code.",
      });
    }

    const enteredOtp = String(otp).trim();
    if (!timingSafeStringEqual(record.otp, enteredOtp)) {
      record.attempts += 1;
      const remaining = 5 - record.attempts;
      return res.status(400).json({
        error: `Incorrect verification code. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.`,
      });
    }

    const db = loadDb();
    const existingUser = findUserByEmail(db, cleanEmail);
    if (!existingUser) {
      otpStore.delete(cleanEmail);
      return res.status(404).json({
        error: "No account found with this email. Please switch to 'Create Account'.",
      });
    }

    otpStore.delete(cleanEmail);
    const { salt, hash } = hashPassword(newPassword);
    existingUser.passwordSalt = salt;
    existingUser.passwordHash = hash;
    existingUser.emailVerified = true;
    saveDb(db);

    setSessionCookie(req, res, existingUser.id);
    return res.json({
      success: true,
      user: toPublicUser(existingUser),
      message: "Password saved successfully! Welcome back.",
    });
  } catch (err: any) {
    console.error("Error in /api/auth/set-password:", err);
    return res.status(500).json({ error: "Failed to save password." });
  }
});

// 3. Auth: Verify Email OTP
app.post("/api/auth/verify-otp", (req, res) => {
  try {
    const { email, otp, upiId } = req.body || {};
    if (!email || !otp) {
      return res.status(400).json({ error: "Email and OTP are required" });
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!isCollegeEmail(cleanEmail)) {
      return res.status(403).json({
        error: "No access other than college domain mail. Sawaari is strictly reserved for Sharda University (@agra.sharda.ac.in).",
      });
    }

    const enteredOtp = otp.toString().trim();

    const record = otpStore.get(cleanEmail);
    if (!record) {
      return res.status(400).json({
        error: "No active verification code found for this email. Please click 'Resend OTP'.",
      });
    }

    if (Date.now() > record.expiresAt) {
      otpStore.delete(cleanEmail);
      return res.status(400).json({
        error: "This verification code has expired (10 minutes limit). Please request a new one.",
      });
    }

    if (record.attempts >= 5) {
      otpStore.delete(cleanEmail);
      return res.status(429).json({
        error: "Too many failed attempts. For security, please request a new verification code.",
      });
    }

    if (!timingSafeStringEqual(record.otp, enteredOtp)) {
      record.attempts += 1;
      const remaining = 5 - record.attempts;
      return res.status(400).json({
        error: `Incorrect OTP code. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.`,
      });
    }

    otpStore.delete(cleanEmail);

    const db = loadDb();
    const existingUser = findUserByEmail(db, cleanEmail);

    if (existingUser) {
      existingUser.emailVerified = true;
      if (!existingUser.upiId && upiId && typeof upiId === "string" && upiId.trim().includes("@")) {
        existingUser.upiId = upiId.trim();
        if (Array.isArray(db.rides)) {
          db.rides.forEach((r) => {
            if (r.driverId === existingUser.id && r.driver) {
              r.driver.upiId = existingUser.upiId;
            }
          });
        }
      }
      saveDb(db);
      setSessionCookie(req, res, existingUser.id);
      return res.json({
        success: true,
        isExisting: true,
        user: toPublicUser(existingUser),
        message: `Welcome back, ${existingUser.name}! Login verified.`,
      });
    }

    return res.json({
      success: true,
      isExisting: false,
      email: cleanEmail,
      message: "Email verified successfully! Please complete your campus profile.",
    });
  } catch (err: any) {
    console.error("Error in /api/auth/verify-otp:", err);
    return res.status(500).json({ error: "Failed to verify OTP." });
  }
});

// 4. Auth: Complete Signup for new verified student/faculty (Google ID token or password required)
app.post("/api/auth/signup", async (req, res) => {
  try {
    const {
      id,
      idToken,
      password,
      email,
      name,
      role,
      phone,
      gender,
      branch,
      year,
      department,
      govIdUploaded,
      upiId,
    } = req.body || {};

    let verifiedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    let verifiedUid = sanitizeValidId(id);

    if (idToken && typeof idToken === "string") {
      const verified = await verifyFirebaseIdToken(idToken);
      if (!verified) {
        return res.status(401).json({ error: "Unable to verify Google sign-in token." });
      }
      verifiedEmail = verified.email;
      verifiedUid = verified.uid;
    }

    if (!verifiedEmail) {
      return res.status(400).json({ error: "Email is required" });
    }
    if (!isCollegeEmail(verifiedEmail)) {
      return res.status(403).json({
        error: "No access other than college domain mail. Sawaari registration is strictly reserved for Sharda University (@agra.sharda.ac.in).",
      });
    }

    const db = loadDb();
    const existing = findUserByEmail(db, verifiedEmail);

    if (existing) {
      const sessionUid = getSessionUserId(req);
      if (sessionUid === existing.id || (idToken && verifiedEmail === existing.email.toLowerCase())) {
        setSessionCookie(req, res, existing.id);
        return res.json({
          user: toPublicUser(existing),
          isExisting: true,
          message: "Account found! Logging in with verified profile.",
        });
      }
      return res.status(409).json({
        error: "An account with this email already exists. Please switch to 'Sign In'.",
      });
    }

    if (!name || typeof name !== "string" || name.trim().length < 2) {
      return res.status(400).json({ error: "Real verified full name is required" });
    }

    let passwordSalt: string | undefined;
    let passwordHash: string | undefined;
    if (password && typeof password === "string" && password.length >= 6) {
      const hashed = hashPassword(password);
      passwordSalt = hashed.salt;
      passwordHash = hashed.hash;
    } else if (!idToken) {
      return res.status(400).json({ error: "A password of at least 6 characters or verified Google sign-in is required." });
    }

    const finalUpi =
      upiId && typeof upiId === "string" && upiId.trim().includes("@")
        ? upiId.trim()
        : verifiedEmail.split("@")[0] + "@okaxis";

    const newId =
      verifiedUid && !db.users.some((u) => u.id === verifiedUid)
        ? verifiedUid
        : "usr_" + crypto.randomBytes(6).toString("hex");

    const finalRole = role === "teacher" ? "teacher" : "student";
    const finalGender = gender === "female" ? "female" : gender === "other" ? "other" : "male";

    const newUser: StoredUser = {
      id: newId,
      email: verifiedEmail,
      name: name.trim(),
      role: finalRole,
      phone: typeof phone === "string" && phone.trim() ? phone.trim() : "",
      phoneVerified: true,
      emailVerified: true,
      idVerified: true,
      govIdUploaded: !!govIdUploaded,
      gender: finalGender,
      branch: finalRole === "student" ? (typeof branch === "string" && branch.trim() ? branch.trim() : "Computer Science & Engineering") : "",
      year: finalRole === "student" ? (typeof year === "string" && year.trim() ? year.trim() : "1st Year") : "",
      department: finalRole === "teacher" ? (typeof department === "string" && department.trim() ? department.trim() : "Engineering & Technology") : "",
      avatarUrl:
        finalGender === "female"
          ? "https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=150&auto=format&fit=crop&q=80"
          : "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150&auto=format&fit=crop&q=80",
      rating: 5.0,
      ratingCount: 0,
      completedRidesCount: 0,
      upiId: finalUpi,
      createdAt: new Date().toISOString(),
      passwordSalt,
      passwordHash,
    };

    db.users.push(newUser);
    saveDb(db);
    setSessionCookie(req, res, newUser.id);

    return res.status(201).json({
      user: toPublicUser(newUser),
      isExisting: false,
      message: "Verified college account created successfully!",
    });
  } catch (err: any) {
    console.error("Error in /api/auth/signup:", err);
    return res.status(500).json({ error: "Failed to complete signup." });
  }
});

// Update Profile (requires authenticated session matching target user ID)
app.patch("/api/auth/profile/:id", (req, res) => {
  if (!verifyCsrfForCookieMutation(req)) {
    return res.status(403).json({ error: "Invalid request origin" });
  }
  const sessionUserId = getSessionUserId(req);
  const { id } = req.params;
  if (!sessionUserId || sessionUserId !== id) {
    return res.status(401).json({ error: "Authentication required to update this profile" });
  }

  const { phone, upiId, govIdUploaded, avatarUrl, branch, year, department } = req.body || {};
  const db = loadDb();
  const user = db.users.find((u) => u.id === id);
  if (!user) {
    return res.status(404).json({ error: "User not found" });
  }

  const safePub = toPublicUser(user);
  if (typeof phone === "string" && phone.trim()) user.phone = phone.trim();
  if (typeof upiId === "string") {
    user.upiId = upiId.trim();
    if (Array.isArray(db.rides)) {
      db.rides.forEach((r) => {
        if (r.driverId === id && r.driver) {
          r.driver.upiId = user.upiId;
        }
      });
    }
    if (Array.isArray(db.bookings)) {
      db.bookings.forEach((b) => {
        if (b.passengerId === id && b.passenger) {
          b.passenger.upiId = user.upiId;
        }
      });
    }
  }
  if (typeof avatarUrl === "string" && avatarUrl.trim()) {
    user.avatarUrl = avatarUrl.trim();
    db.rides.forEach((r) => {
      if (r.driverId === id && r.driver) {
        r.driver.avatarUrl = user.avatarUrl;
      }
    });
    db.bookings.forEach((b) => {
      if (b.passengerId === id && b.passenger) {
        b.passenger.avatarUrl = user.avatarUrl;
      }
    });
  }
  if (govIdUploaded !== undefined) {
    user.govIdUploaded = !!govIdUploaded;
    user.idVerified = !!govIdUploaded;
  }
  if (user.role === "student") {
    if (typeof branch === "string" && branch.trim()) user.branch = branch.trim();
    if (typeof year === "string" && year.trim()) user.year = year.trim();
  } else {
    if (typeof department === "string" && department.trim()) user.department = department.trim();
  }

  void safePub;
  saveDb(db);
  res.json({ user: toPublicUser(user) });
});

// Admin correction for verified real name only (disabled without matching admin key)
app.patch("/api/admin/correct-name/:id", (req, res) => {
  const adminKey = process.env.ADMIN_API_KEY;
  if (!adminKey || req.headers["x-admin-key"] !== adminKey) {
    return res.status(403).json({ error: "Admin authorization required" });
  }
  const { id } = req.params;
  const { correctedName, reason } = req.body || {};
  if (!correctedName || typeof correctedName !== "string" || correctedName.trim().length < 2) {
    return res.status(400).json({ error: "Valid corrected name required" });
  }
  const db = loadDb();
  const user = db.users.find((u) => u.id === id);
  if (!user) return res.status(404).json({ error: "User not found" });

  user.name = correctedName.trim();
  db.rides.forEach((r) => {
    if (r.driverId === id && r.driver) {
      r.driver.name = user.name;
    }
  });
  saveDb(db);
  res.json({ user: toPublicUser(user), message: `Name corrected to "${user.name}" (Reason: ${reason || "Admin typo audit"})` });
});

// Get user list (never exposes password hashes; omits contact PII when unauthenticated)
app.get("/api/users", (req, res) => {
  const db = loadDb();
  const sessionUid = getSessionUserId(req);
  res.json({
    users: db.users.map((u) => (sessionUid ? toPublicUser(u) : toDirectoryUser(u))),
  });
});

// Get single user (never exposes password hashes; omits contact PII when unauthenticated)
app.get("/api/users/:id", (req, res) => {
  const db = loadDb();
  const user = db.users.find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ error: "User not found" });
  const sessionUid = getSessionUserId(req);
  res.json({ user: sessionUid ? toPublicUser(user) : toDirectoryUser(user) });
});

// 3. Rides: Search & Filter
app.get("/api/rides", (req, res) => {
  const { from, to, date, vehicleType, femaleOnly, minPrice, maxPrice, timeWindow, currentUserId } = req.query;
  const db = loadDb();
  syncRideStatuses(db);

  const nowMs = Date.now();

  // Find blocked users by or of current user
  let blockedIds = new Set<string>();
  if (currentUserId && typeof currentUserId === "string") {
    db.blocks.forEach((b) => {
      if (b.blockerId === currentUserId) blockedIds.add(b.blockedUserId);
      if (b.blockedUserId === currentUserId) blockedIds.add(b.blockerId);
    });
  }

  let filtered = db.rides.filter((r) => {
    // The ride MUST remain visible until the ride is completed or cancelled
    if (r.status === "completed" || r.status === "cancelled") {
      return false;
    }

    // Exclude rides where driver is blocked
    if (blockedIds.has(r.driverId)) return false;

    // Filter by vehicle type
    if (vehicleType && vehicleType !== "all" && r.vehicleType !== vehicleType) return false;

    // Filter by female-only
    if (femaleOnly === "true" && !r.femaleOnly) return false;

    // Filter by price
    if (minPrice && r.pricePerSeat < Number(minPrice)) return false;
    if (maxPrice && r.pricePerSeat > Number(maxPrice)) return false;

    // Filter by From (checks name, landmark, and tokens)
    if (from && typeof from === "string" && from.trim() !== "") {
      const q = from.toLowerCase().trim();
      const name = (r.fromLocation.name || "").toLowerCase();
      const landmark = (r.fromLocation.landmark || "").toLowerCase();
      const directMatch = name.includes(q) || landmark.includes(q) || q.includes(name);
      if (!directMatch) {
        const tokens = q.split(/[\s,-]+/).filter((t) => t.length > 2 && !["the", "and", "near", "road", "gate"].includes(t));
        const tokenMatch = tokens.length > 0 && tokens.some((t) => name.includes(t) || landmark.includes(t));
        if (!tokenMatch) return false;
      }
    }

    // Filter by To (checks name, landmark, and tokens)
    if (to && typeof to === "string" && to.trim() !== "") {
      const q = to.toLowerCase().trim();
      const name = (r.toLocation.name || "").toLowerCase();
      const landmark = (r.toLocation.landmark || "").toLowerCase();
      const directMatch = name.includes(q) || landmark.includes(q) || q.includes(name);
      if (!directMatch) {
        const tokens = q.split(/[\s,-]+/).filter((t) => t.length > 2 && !["the", "and", "near", "road", "gate"].includes(t));
        const tokenMatch = tokens.length > 0 && tokens.some((t) => name.includes(t) || landmark.includes(t));
        if (!tokenMatch) return false;
      }
    }

    // Filter by Date
    if (date && typeof date === "string" && date.trim() !== "") {
      const targetDate = date.trim();
      const rideDate = r.departureTime.split("T")[0];
      const matchDate = rideDate === targetDate || (r.selectedDates && r.selectedDates.includes(targetDate));
      if (!matchDate) return false;
    }

    // Filter by Time window (morning: 5am-12pm, afternoon: 12pm-5pm, evening: 5pm-11pm)
    if (timeWindow && timeWindow !== "all") {
      const hour = new Date(r.departureTime).getHours();
      if (timeWindow === "morning" && (hour < 5 || hour >= 12)) return false;
      if (timeWindow === "afternoon" && (hour < 12 || hour >= 17)) return false;
      if (timeWindow === "evening" && hour < 17) return false;
    }

    return true;
  });

  // Sort by soonest departure time
  filtered.sort((a, b) => new Date(a.departureTime).getTime() - new Date(b.departureTime).getTime());

  res.json({ rides: filtered });
});

// Single ride details
app.get("/api/rides/:id", (req, res) => {
  const db = loadDb();
  syncRideStatuses(db);
  const ride = db.rides.find((r) => r.id === req.params.id);
  if (!ride) return res.status(404).json({ error: "Ride not found" });

  // Refresh driver data in case ratings changed
  const currentDriver = db.users.find((u) => u.id === ride.driverId);
  if (currentDriver) {
    ride.driver = toPublicUser(currentDriver);
  }

  // Get accepted passenger count & confirmed passenger list (if viewer is driver or accepted passenger)
  const acceptedBookings = db.bookings.filter((b) => b.rideId === ride.id && b.status === "accepted");

  res.json({
    ride,
    confirmedPassengersCount: acceptedBookings.reduce((sum, b) => sum + b.seatsRequested, 0),
  });
});

// Publish a ride
app.post("/api/rides", (req, res) => {
  const {
    driverId,
    fromLocation,
    toLocation,
    departureTime,
    selectedDates,
    recurringDays,
    vehicleType,
    vehicleModel,
    seatsAvailable,
    pricePerSeat,
    femaleOnly,
    notes,
  } = req.body;

  const db = loadDb();
  syncRideStatuses(db);
  const driver = db.users.find((u) => u.id === driverId);
  if (!driver) return res.status(404).json({ error: "Driver account not found" });

  if (!fromLocation || !toLocation || !departureTime || !vehicleType) {
    return res.status(400).json({ error: "Missing required ride details" });
  }

  // Validate that departure time is in the future (with 5 min buffer for network & review delay)
  const depTimeMs = new Date(departureTime).getTime();
  if (isNaN(depTimeMs) || depTimeMs <= Date.now() - 5 * 60 * 1000) {
    return res.status(400).json({ error: "Departure time must be in the future. Please select an upcoming departure time." });
  }

  // Seats rule: Bike/Activa = 1, Car = 3-4
  let maxSeats = vehicleType === "car" ? 4 : 1;
  let seats = Number(seatsAvailable) || 1;
  if (vehicleType !== "car") {
    seats = 1; // Strict rule: bike/activa max 1 seat
  } else if (seats > 4) {
    seats = 4;
  } else if (seats < 1) {
    seats = 1;
  }

  const isFemaleDriver = String(driver.gender || "").toLowerCase().trim() === "female";
  if (femaleOnly && !isFemaleDriver) {
    return res.status(403).json({ error: "Only female drivers can publish a Female-Only ride." });
  }

  const newRide: Ride = {
    id: "ride_" + Math.random().toString(36).substring(2, 10),
    driverId,
    driver: toPublicUser(driver),
    fromLocation,
    toLocation,
    departureTime,
    selectedDates: Array.isArray(selectedDates) && selectedDates.length > 0 ? selectedDates : [departureTime.split("T")[0]],
    recurringDays: Array.isArray(recurringDays) ? recurringDays : undefined,
    vehicleType,
    vehicleModel: vehicleModel?.trim() || (vehicleType === "bike" ? "Motorcycle" : vehicleType === "activa" ? "Activa Scooter" : "Car"),
    totalSeats: seats,
    seatsRemaining: seats,
    pricePerSeat: Number(pricePerSeat) || 30,
    femaleOnly: Boolean(femaleOnly) && isFemaleDriver,
    notes: notes?.trim() || undefined,
    status: "upcoming",
    createdAt: new Date().toISOString(),
  };

  db.rides.unshift(newRide);
  saveDb(db);

  res.status(201).json({ ride: newRide, message: "Ride successfully published and live!" });
});

// Update ride status (completed, cancelled)
app.patch("/api/rides/:id/status", (req, res) => {
  const { id } = req.params;
  const { status, driverId } = req.body;
  const db = loadDb();
  const ride = db.rides.find((r) => r.id === id);
  if (!ride) return res.status(404).json({ error: "Ride not found" });
  if (ride.driverId !== driverId) return res.status(403).json({ error: "Only the ride driver can update this status" });

  if (status === "completed") {
    completeRide(db, id);
  } else {
    ride.status = status;
    if (status === "cancelled") {
      // Notify accepted passengers about cancellation
      const acceptedBookings = db.bookings.filter((b) => b.rideId === id && b.status === "accepted");
      acceptedBookings.forEach((b) => {
        b.status = "cancelled";
        db.notifications.unshift({
          id: "notif_" + Math.random().toString(36).substring(2, 9),
          userId: b.passengerId,
          type: "ride_cancelled",
          title: "Ride Cancelled by Driver",
          body: `The ride scheduled for ${new Date(ride.departureTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} has been cancelled.`,
          rideId: id,
          read: false,
          createdAt: new Date().toISOString(),
        });
      });
    }
  }

  saveDb(db);
  res.json({ ride });
});

// 4. Booking Requests
app.post("/api/bookings", (req, res) => {
  const { rideId, passengerId, seatsRequested, message } = req.body;
  const db = loadDb();

  const ride = db.rides.find((r) => r.id === rideId);
  if (!ride) return res.status(404).json({ error: "Ride not found" });

  const passenger = db.users.find((u) => u.id === passengerId);
  if (!passenger) return res.status(404).json({ error: "Passenger profile not found" });

  if (ride.driverId === passengerId) {
    return res.status(400).json({ error: "You cannot book your own ride" });
  }

  // Check if passenger is blocked
  const isBlocked = db.blocks.some(
    (b) =>
      (b.blockerId === ride.driverId && b.blockedUserId === passengerId) ||
      (b.blockerId === passengerId && b.blockedUserId === ride.driverId)
  );
  if (isBlocked) {
    return res.status(403).json({ error: "Booking unavailable due to user safety preferences" });
  }

  // Check female-only and male-to-female driver restrictions
  const liveDriver = db.users.find((u) => u.id === ride.driverId);
  const driverGender = String(liveDriver?.gender || ride.driver?.gender || "").toLowerCase().trim();
  const passengerGender = String(passenger.gender || "").toLowerCase().trim();

  if (ride.femaleOnly && passengerGender !== "female") {
    return res.status(403).json({
      error:
        passengerGender === "male"
          ? "Your account is registered as Male. Female-only rides can only be requested or booked by verified female students and faculty."
          : "This ride is reserved exclusively for verified female students and faculty.",
    });
  }

  if (passengerGender === "male" && driverGender === "female") {
    return res.status(403).json({
      error:
        "Your account is registered as Male. For campus safety, male accounts cannot request or book rides offered by female drivers.",
    });
  }

  // Check existing pending or accepted booking
  const existingBooking = db.bookings.find(
    (b) => b.rideId === rideId && b.passengerId === passengerId && (b.status === "pending" || b.status === "accepted")
  );
  if (existingBooking) {
    return res.status(400).json({
      error: `You already have a ${existingBooking.status} booking for this ride`,
      booking: existingBooking,
    });
  }

  const neededSeats = Number(seatsRequested) || 1;
  if (neededSeats > ride.seatsRemaining) {
    return res.status(400).json({ error: `Only ${ride.seatsRemaining} seat(s) remaining on this ride` });
  }

  const newBooking: BookingRequest = {
    id: "bk_" + Math.random().toString(36).substring(2, 10),
    rideId,
    passengerId,
    passenger: toPublicUser(passenger),
    seatsRequested: neededSeats,
    status: "pending",
    message: message?.trim() || undefined,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  db.bookings.push(newBooking);

  // Notify driver
  db.notifications.unshift({
    id: "notif_" + Math.random().toString(36).substring(2, 9),
    userId: ride.driverId,
    type: "booking_request",
    title: "New Ride Request 🛎️",
    body: `${passenger.name} (${passenger.role === "student" ? passenger.branch : passenger.department}) requested ${neededSeats} seat(s).`,
    rideId,
    read: false,
    createdAt: new Date().toISOString(),
  });

  saveDb(db);
  res.status(201).json({ booking: newBooking, message: "Booking request submitted! Waiting for driver approval." });
});

// Manage Ride screen: Driver views all bookings for a specific ride
app.get("/api/rides/:id/bookings", (req, res) => {
  const { id } = req.params;
  const { driverId } = req.query;
  const db = loadDb();

  const ride = db.rides.find((r) => r.id === id);
  if (!ride) return res.status(404).json({ error: "Ride not found" });

  const rideBookings = db.bookings.filter((b) => b.rideId === id);

  // Refresh passenger profiles in bookings
  rideBookings.forEach((b) => {
    const p = db.users.find((u) => u.id === b.passengerId);
    if (p) b.passenger = toPublicUser(p);
  });

  const pendingRequests = rideBookings.filter((b) => b.status === "pending");
  const confirmedPassengers = rideBookings.filter((b) => b.status === "accepted");
  const declinedRequests = rideBookings.filter((b) => b.status === "declined");

  res.json({
    ride,
    pendingRequests,
    confirmedPassengers,
    declinedRequests,
  });
});

// Driver responds to booking (accept/decline)
app.patch("/api/bookings/:id/status", (req, res) => {
  const { id } = req.params;
  const { status, driverId } = req.body; // status: 'accepted' | 'declined'
  const db = loadDb();

  const booking = db.bookings.find((b) => b.id === id);
  if (!booking) return res.status(404).json({ error: "Booking request not found" });

  const ride = db.rides.find((r) => r.id === booking.rideId);
  if (!ride) return res.status(404).json({ error: "Associated ride not found" });

  if (ride.driverId !== driverId) {
    return res.status(403).json({ error: "Only the ride driver can approve or decline requests" });
  }

  if (status === "accepted") {
    const livePassenger = db.users.find((u) => u.id === booking.passengerId);
    const liveDriver = db.users.find((u) => u.id === ride.driverId);
    const passengerGender = String(livePassenger?.gender || booking.passenger?.gender || "").toLowerCase().trim();
    const driverGender = String(liveDriver?.gender || ride.driver?.gender || "").toLowerCase().trim();

    if (ride.femaleOnly && passengerGender !== "female") {
      return res.status(403).json({ error: "This ride is reserved exclusively for female students and faculty." });
    }
    if (passengerGender === "male" && driverGender === "female") {
      return res.status(403).json({ error: "Male accounts cannot be accepted on rides offered by female drivers." });
    }
    if (ride.seatsRemaining < booking.seatsRequested) {
      return res.status(400).json({ error: "Not enough seats remaining to accept this request" });
    }
    booking.status = "accepted";
    booking.updatedAt = new Date().toISOString();

    // Decrease seats remaining
    ride.seatsRemaining -= booking.seatsRequested;
    if (ride.seatsRemaining <= 0) {
      ride.status = "full";
    }

    // Send notification to passenger
    db.notifications.unshift({
      id: "notif_" + Math.random().toString(36).substring(2, 9),
      userId: booking.passengerId,
      type: "booking_accepted",
      title: "Booking Accepted! 🎉",
      body: `${ride.driver.name} accepted your booking request for ${ride.fromLocation.name} ➔ ${ride.toLocation.name}. In-app chat is now unlocked!`,
      rideId: ride.id,
      read: false,
      createdAt: new Date().toISOString(),
    });
  } else if (status === "declined") {
    // If it was previously accepted, return seats
    if (booking.status === "accepted") {
      ride.seatsRemaining += booking.seatsRequested;
      if (ride.seatsRemaining > 0 && ride.status === "full") {
        ride.status = "upcoming";
      }
    }
    booking.status = "declined";
    booking.updatedAt = new Date().toISOString();

    // Send notification to passenger
    db.notifications.unshift({
      id: "notif_" + Math.random().toString(36).substring(2, 9),
      userId: booking.passengerId,
      type: "booking_declined",
      title: "Booking Update",
      body: `Your booking request for ${ride.fromLocation.name} ➔ ${ride.toLocation.name} could not be accepted.`,
      rideId: ride.id,
      read: false,
      createdAt: new Date().toISOString(),
    });
  }

  saveDb(db);
  res.json({ booking, ride });
});

// My Rides: Upcoming and Past, As Driver and As Passenger
app.get("/api/my-rides/:userId", (req, res) => {
  const { userId } = req.params;
  const db = loadDb();
  syncRideStatuses(db);

  const nowMs = Date.now();

  // As Driver - stays in upcoming until explicitly completed or cancelled
  const driverRides = db.rides.filter((r) => r.driverId === userId);
  const driverUpcoming = driverRides.filter(
    (r) => r.status !== "completed" && r.status !== "cancelled"
  );
  const driverPast = driverRides.filter(
    (r) => r.status === "completed" || r.status === "cancelled"
  );

  // As Passenger - stays in upcoming until ride is completed or cancelled
  const userBookings = db.bookings.filter((b) => b.passengerId === userId);
  const passengerBookingsWithRides = userBookings.map((b) => {
    const ride = db.rides.find((r) => r.id === b.rideId);
    return {
      booking: b,
      ride,
    };
  }).filter((item) => !!item.ride);

  const passengerUpcoming = passengerBookingsWithRides.filter(
    (item) => item.ride!.status !== "completed" && item.ride!.status !== "cancelled"
  );
  const passengerPast = passengerBookingsWithRides.filter(
    (item) => item.ride!.status === "completed" || item.ride!.status === "cancelled"
  );

  res.json({
    driver: {
      upcoming: driverUpcoming,
      past: driverPast,
    },
    passenger: {
      upcoming: passengerUpcoming,
      past: passengerPast,
    },
  });
});

// 5. In-App Chat
app.get("/api/messages/:rideId", (req, res) => {
  const { rideId } = req.params;
  const { userId } = req.query;
  const db = loadDb();

  const ride = db.rides.find((r) => r.id === rideId);
  if (!ride) return res.status(404).json({ error: "Ride not found" });

  // Verify access: user must be driver or confirmed passenger
  const isDriver = ride.driverId === userId;
  const isConfirmedPassenger = db.bookings.some(
    (b) => b.rideId === rideId && b.passengerId === userId && b.status === "accepted"
  );

  if (!isDriver && !isConfirmedPassenger) {
    return res.status(403).json({ error: "Chat unlocks once a ride booking is accepted" });
  }

  const rideMessages = db.messages.filter((m) => m.rideId === rideId);
  res.json({ messages: rideMessages });
});

app.post("/api/messages", (req, res) => {
  const { rideId, senderId, receiverId, text } = req.body;
  if (!text || text.trim().length === 0) {
    return res.status(400).json({ error: "Message text cannot be empty" });
  }

  const db = loadDb();
  const sender = db.users.find((u) => u.id === senderId);
  const receiver = db.users.find((u) => u.id === receiverId);
  if (!sender || !receiver) return res.status(404).json({ error: "Sender or receiver not found" });

  const newMsg: ChatMessage = {
    id: "msg_" + Math.random().toString(36).substring(2, 10),
    rideId,
    senderId,
    senderName: sender.name,
    receiverId,
    text: text.trim(),
    createdAt: new Date().toISOString(),
  };

  db.messages.push(newMsg);

  // Notify recipient
  db.notifications.unshift({
    id: "notif_" + Math.random().toString(36).substring(2, 9),
    userId: receiverId,
    type: "new_message",
    title: `Message from ${sender.name} 💬`,
    body: text.trim().length > 60 ? text.trim().substring(0, 57) + "..." : text.trim(),
    rideId,
    read: false,
    createdAt: new Date().toISOString(),
  });

  saveDb(db);
  res.status(201).json({ message: newMsg });
});

// 6. Ratings & Reviews
app.post("/api/ratings", (req, res) => {
  const { rideId, fromUserId, toUserId, stars, comment } = req.body;
  const db = loadDb();

  if (!fromUserId || !toUserId || !rideId) {
    return res.status(400).json({ error: "Missing required fields: rideId, fromUserId, toUserId" });
  }

  if (fromUserId === toUserId) {
    return res.status(400).json({ error: "You cannot rate yourself" });
  }

  const numStars = Number(stars);
  if (!numStars || numStars < 1 || numStars > 5) {
    return res.status(400).json({ error: "Rating must be between 1 and 5 stars" });
  }

  // Check if already rated for this ride
  const existing = db.ratings.find(
    (r) => r.rideId === rideId && r.fromUserId === fromUserId && r.toUserId === toUserId
  );
  if (existing) {
    return res.status(400).json({ error: "You have already submitted a rating for this user on this ride" });
  }

  const newRating: ReviewRating = {
    id: "rt_" + Math.random().toString(36).substring(2, 10),
    rideId,
    fromUserId,
    toUserId,
    stars: numStars,
    comment: comment?.trim() || undefined,
    createdAt: new Date().toISOString(),
  };

  db.ratings.push(newRating);
  
  // Recalculate recipient user's average rating, review count, and completed rides
  const updatedTargetUser = recalculateUserStats(db, toUserId);

  // Notify recipient immediately
  const fromUser = db.users.find((u) => u.id === fromUserId);
  db.notifications.unshift({
    id: "notif_" + Math.random().toString(36).substring(2, 9),
    userId: toUserId,
    type: "rating_received",
    title: "New Rating Received ⭐",
    body: `${fromUser?.name || "A fellow Sharda student"} left you a ${numStars}-star rating.`,
    rideId,
    read: false,
    createdAt: new Date().toISOString(),
  });

  saveDb(db);
  res.status(201).json({
    rating: newRating,
    user: updatedTargetUser,
    message: "Rating saved and user score updated successfully!",
  });
});

app.get("/api/ratings/status", (req, res) => {
  const { rideId, fromUserId, toUserId } = req.query;
  const db = loadDb();
  if (toUserId && typeof toUserId === "string") {
    const existing = db.ratings.find(
      (r) => r.rideId === rideId && r.fromUserId === fromUserId && r.toUserId === toUserId
    );
    return res.json({ hasRated: !!existing, rating: existing });
  }

  // If toUserId not passed, return all ratings for this ride by fromUserId
  const submittedRatings = db.ratings.filter(
    (r) => r.rideId === rideId && r.fromUserId === fromUserId
  );
  res.json({
    hasRated: submittedRatings.length > 0,
    ratedUserIds: submittedRatings.map((r) => r.toUserId),
    ratings: submittedRatings,
  });
});

app.get("/api/ratings/by-user/:userId", (req, res) => {
  const { userId } = req.params;
  const db = loadDb();
  const submitted = Array.isArray(db.ratings)
    ? db.ratings.filter((r) => r.fromUserId === userId)
    : [];
  res.json({
    ratings: submitted,
    ratedPairs: submitted.map((r) => `${r.rideId}_${r.toUserId}`),
    ratedRideIds: submitted.map((r) => r.rideId),
  });
});

app.get("/api/ratings/user/:userId", (req, res) => {
  const { userId } = req.params;
  const db = loadDb();
  const user = db.users.find((u) => u.id === userId);
  const userRatings = Array.isArray(db.ratings) ? db.ratings.filter((r) => r.toUserId === userId) : [];
  
  // Attach reviewer real names and details
  const enriched = userRatings.map((r) => {
    const reviewer = db.users.find((u) => u.id === r.fromUserId);
    return {
      ...r,
      reviewerName: reviewer?.name || "Verified Student",
      reviewerRole: reviewer?.role || "student",
      reviewerBranch: reviewer?.branch || reviewer?.department,
      reviewerAvatar: reviewer?.avatarUrl,
    };
  });

  const sum = userRatings.reduce((acc, curr) => acc + curr.stars, 0);
  const averageRating = userRatings.length > 0 ? Number((sum / userRatings.length).toFixed(1)) : (user?.rating ?? 5.0);
  const totalReviews = userRatings.length;
  const completedRides = user?.completedRidesCount ?? 0;

  res.json({
    ratings: enriched,
    averageRating,
    totalReviews,
    completedRides,
    user,
  });
});

// 7. Safety Tools: Report & Block
app.post("/api/safety/report", (req, res) => {
  const { reporterId, reportedUserId, rideId, reason, description } = req.body;
  if (!reason || !description || description.trim().length < 5) {
    return res.status(400).json({ error: "Please provide a reason and detailed description" });
  }

  const db = loadDb();
  const newReport: SafetyReport = {
    id: "rep_" + Math.random().toString(36).substring(2, 10),
    reporterId,
    reportedUserId,
    rideId,
    reason: reason.trim(),
    description: description.trim(),
    status: "pending_review",
    createdAt: new Date().toISOString(),
  };

  db.reports.push(newReport);
  saveDb(db);

  res.status(201).json({
    report: newReport,
    message: "Concern logged securely for Sharda University campus administration review.",
  });
});

app.get("/api/safety/reports/:userId", (req, res) => {
  const { userId } = req.params;
  const db = loadDb();
  const userReports = db.reports.filter((r) => r.reporterId === userId);
  res.json({ reports: userReports });
});

app.post("/api/safety/block", (req, res) => {
  const { blockerId, blockedUserId } = req.body;
  if (blockerId === blockedUserId) {
    return res.status(400).json({ error: "Cannot block yourself" });
  }

  const db = loadDb();
  const existing = db.blocks.find((b) => b.blockerId === blockerId && b.blockedUserId === blockedUserId);
  if (existing) {
    return res.json({ block: existing, message: "User is already blocked" });
  }

  const newBlock: UserBlock = {
    id: "blk_" + Math.random().toString(36).substring(2, 10),
    blockerId,
    blockedUserId,
    createdAt: new Date().toISOString(),
  };

  db.blocks.push(newBlock);
  saveDb(db);

  const blockedUser = db.users.find((u) => u.id === blockedUserId);
  res.status(201).json({
    block: newBlock,
    message: `${blockedUser?.name || "Student"} has been blocked and hidden from your search results and ride requests.`,
  });
});

app.delete("/api/safety/block", (req, res) => {
  const { blockerId, blockedUserId } = req.body;
  const db = loadDb();
  db.blocks = db.blocks.filter((b) => !(b.blockerId === blockerId && b.blockedUserId === blockedUserId));
  saveDb(db);
  res.json({ message: "User unblocked successfully" });
});

app.get("/api/safety/blocks/:userId", (req, res) => {
  const { userId } = req.params;
  const db = loadDb();
  const userBlocks = db.blocks.filter((b) => b.blockerId === userId);
  const enriched = userBlocks.map((b) => {
    const user = db.users.find((u) => u.id === b.blockedUserId);
    return {
      ...b,
      blockedUser: user,
    };
  });
  res.json({ blocks: enriched });
});

// 8. Notifications
app.get("/api/notifications/:userId", (req, res) => {
  const { userId } = req.params;
  const db = loadDb();
  const userNotifs = db.notifications.filter((n) => n.userId === userId);
  res.json({ notifications: userNotifs });
});

app.patch("/api/notifications/:id/read", (req, res) => {
  const { id } = req.params;
  const db = loadDb();
  const notif = db.notifications.find((n) => n.id === id);
  if (notif) {
    notif.read = true;
    saveDb(db);
  }
  res.json({ success: true });
});

app.post("/api/notifications/mark-all-read", (req, res) => {
  const { userId } = req.body;
  const db = loadDb();
  db.notifications.forEach((n) => {
    if (n.userId === userId) n.read = true;
  });
  saveDb(db);
  res.json({ success: true });
});

// -------------------------------------------------------------
// VITE MIDDLEWARE SETUP
// -------------------------------------------------------------
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Sawaari server active on http://0.0.0.0:${PORT}`);
  });
}

startServer();
