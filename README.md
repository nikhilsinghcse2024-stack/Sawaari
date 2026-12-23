# Sawaari — Campus Ride-Sharing (Free-Tier Production Guide)

Sawaari is built exclusively for **Sharda University Agra** and designed to run entirely on **free plans** (**Firebase Spark** + **Brevo Free**). No Blaze plan, Cloud Functions, Firebase Storage, phone/SMS auth, BigQuery, PITR, scheduled backups, or paid App Check enforcement are required.

## 1. Prerequisites (Free Only)
- Node.js 20+
- Firebase CLI (`npm install -g firebase-tools`)
- Java 11+ (only needed locally to run the Firestore Emulator Suite rules test)
- Brevo free account (300 emails/day free cap)

## 2. Single Source of Truth Config
- Firebase client config lives in `firebase-applet-config.json` (project `daring-option-8lcf1`, database `ai-studio-sawaari-98ef3122-4a5b-438b-922e-176f2fba65e9`).
- Firebase CLI target config lives in `firebase.json`.
- Security rules live in `firestore.rules`.
- Composite indexes live in `firestore.indexes.json`.
- Server secrets (`BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, optional `FIREBASE_SERVICE_ACCOUNT`) belong in the environment/secrets panel only — never in client code or Git.

## 3. Deploying Firestore Rules & Composite Indexes (Step by Step)
1. Log in to Firebase CLI:
   ```bash
   firebase login
   ```
2. Select the project:
   ```bash
   firebase use daring-option-8lcf1
   ```
3. Validate rules syntax locally with ESLint:
   ```bash
   npx eslint firestore.rules
   ```
4. Deploy rules and indexes to your named database:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes
   ```
5. Verify in **Firebase Console → Firestore Database → Rules** that the published timestamp updated, and under **Indexes** that all composite indexes show **Enabled**.

## 4. Testing Firestore Rules Locally (Free Emulator Suite)
Requires Java 11+ installed on your machine:
```bash
npx firebase emulators:exec --only firestore "node --experimental-strip-types firestore.rules.test.ts"
```
This runs all persona checks (signed-out, student scraping `users`, cross-user PII vs `publicProfiles`, unverified admin spoof, wrong domain, male booking female-only/female-driver ride, bike >1 seat, deterministic ratings, outsider chat read, and write-only `app_problem` reports).

## 5. Free Error Monitoring (Optional Sentry)
1. Create a free Developer account at [sentry.io](https://sentry.io) and create a **React / Browser** project.
2. Copy the DSN and set `VITE_SENTRY_DSN` in your environment variables.
3. No PII (emails, phone numbers, OTPs) is ever sent; user IDs are hashed with FNV-1a.

## 6. Free Quota Monitoring & 70% Action Playbook
Where to check daily usage:
- **Firebase Console → Firestore → Usage** (Spark free limits: **50,000 reads/day**, **20,000 writes/day**, **20,000 deletes/day**, **1 GiB storage**). Target budget: ≤25,000 reads/day, ≤8,000 writes/day.
- **Brevo Dashboard → Transactional → Statistics** (Free limit: **300 emails/day**). Target budget: ≤150 OTP emails/day.

What to do if usage reaches **70%** of any free limit:
1. **Firestore reads ≥ 35,000/day**: Temporarily lower `getRidesPage` page size from `20` to `10`, increase client-side session cache lifetime, and pause the admin JSON backup export.
2. **Firestore writes ≥ 14,000/day**: Verify no loop is hammering `notifications` or `reports` (check `reports` for spikes), and tighten `PROBLEM_REPORT_COOLDOWN_MS`.
3. **Brevo emails ≥ 210/day**: Confirm persistent auth is keeping returning students logged in (OTP is only for signup/new device/password reset) and lower `OTP_MAX_PER_HOUR` in `server.ts` from `3` to `2`.
4. **Brevo IP block**: In **Brevo → Security → Authorised IPs**, disable IP blocking (or whitelist outbound egress) so container restarts never trigger `401 unauthorised IP`.

## 7. Free Data Backups (Without Paid PITR)
1. Sign in as the verified admin account (`mr.nikhil0988@gmail.com`).
2. Open **Profile → Admin Data Backup → Export data (JSON)**.
3. Store the downloaded `sawaari-backup-YYYY-MM-DD.json` safely offline.
   > **Note**: Each export reads up to 500 docs per collection and consumes Firestore read quota — run once daily or before major changes.
