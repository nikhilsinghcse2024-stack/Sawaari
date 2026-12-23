# Sawaari Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Default Deny**: Every document path not explicitly matched is denied (`read, write: if false`).
2. **Verified Campus Identity**: Every authenticated read/write (except the single `/test/connection` health doc) requires `request.auth != null`, `request.auth.token.email_verified == true`, and an allowed Sharda University domain (`@agra.sharda.ac.in`, `@ug.sharda.ac.in`, `@sharda.ac.in`, `*.sharda.ac.in`) or the bootstrapped admin email (`mr.nikhil0988@gmail.com`).
3. **PII Isolation (Split Collection)**:
   - `users/{userId}` stores private PII (`email`, `phone`, `upiId`, `govIdUploaded`). Only the owner (`request.auth.uid == userId`) or admin can `get`. `list` is **always denied**.
   - `publicProfiles/{userId}` stores non-PII (`id`, `name`, `photoURL`, `role`, `gender`, `branch`, `year`, `department`, `vehicleType`, `rating`, `ratingCount`, `completedRidesCount`, `updatedAt`). Verified campus users may `get` single docs only; `list` is **always denied**.
4. **Privilege Escalation Prevention**: Users can never set or modify `isAdmin`, `role` (after creation), `rating`, `ratingCount`, `completedRidesCount`, `emailVerified`, `phoneVerified`, or `idVerified`.
5. **Female-Only Safety Invariant**:
   - Only female drivers (`gender == 'female'`) can create a ride with `femaleOnly == true`.
   - Male passengers (`gender == 'male'`) cannot create a booking for a `femaleOnly` ride OR any ride driven by a female driver.
6. **Atomic Seat Integrity**: Seat counts satisfy `0 <= seatsRemaining <= totalSeats` and `totalSeats <= 1` for bike/activa, `totalSeats <= 4` for car. Client updates run inside `runTransaction` so two riders cannot claim the last seat.
7. **Rating Integrity**: Ratings can only be created when the ride has `status == 'completed'`, `fromUserId == request.auth.uid`, `fromUserId != toUserId`, deterministic ID `${rideId}_${fromUserId}_${toUserId}` (enforcing one rating per ride per pair), and `createdAt == request.time` (no future-dated ratings).
8. **Secure List Queries**: Every `allow list` validates `resource.data` directly (no blanket `allow list: if isSignedIn()`).
9. **Terminal State Locking**: Completed/cancelled rides and declined/cancelled bookings cannot be mutated by non-admins.
10. **Path & Size Hardening**: Document IDs match `^[a-zA-Z0-9_\-]+$` and are `<= 128` chars. All string fields enforce explicit `.size()` bounds.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Fail with PERMISSION_DENIED)
1. **Unauthenticated List Users**: Signed-out `list` on `/users`.
2. **Campus User List Users (Scraping)**: Verified student `list` on `/users`.
3. **Cross-User PII Read**: Student A calls `get` on `/users/{studentB}` to steal phone/email/UPI.
4. **Unverified Email Spoof**: User with `email: "mr.nikhil0988@gmail.com"` and `email_verified: false` calls `get` on `/rides/{rideId}`.
5. **Wrong Domain User**: User with `email: "hacker@gmail.com"` and `email_verified: true` calls `list` on `/rides`.
6. **Self-Admin Shadow Update**: Student updates `/users/{self}` with `{ isAdmin: true }`.
7. **Self-Rating Tamper**: Student updates `/users/{self}` or `/publicProfiles/{self}` with `{ rating: 5, ratingCount: 999 }`.
8. **Male Rider Booking Female-Only Ride**: Male passenger creates `/bookings/{id}` for a ride where `femaleOnly: true` (or `driver.gender == 'female'`).
9. **Oversized Vehicle / Seat Spoof**: Driver creates a bike ride with `totalSeats: 4` or `seatsRemaining: 10`.
10. **Future-Dated / Duplicate Rating**: User creates `/ratings/{wrongId}` on an `upcoming` ride or with `createdAt` in the future.
11. **Non-Participant Chat Read**: Outsider calls `list` on `/messages` filtered only by `rideId`.
12. **Resource Poisoning / Shadow Field**: User creates `/reports/{id}` with a 5,000-char description or an extra unknown field `isResolved: true`.

## 3. Running Rules Tests Locally
```bash
npm install --save-dev @firebase/rules-unit-testing vitest
# Requires Java 11+ installed locally
npx firebase emulators:exec --only firestore "npx vitest run firestore.rules.test.ts"
```
