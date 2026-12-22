# Sawaari Security Specification & Audit

## 1. Data Invariants

1. **Campus Authentication Invariant:** All Firestore reads and writes strictly require authentication with an official Sharda University email ending in `@agra.sharda.ac.in`. Non-college accounts or unverified sessions are rejected.
2. **Immutable Real Name Invariant:** A user's verified name (`name`) in `users/{userId}` cannot be changed by the user on profile updates (`incoming().name == existing().name`).
3. **Owner Profile Integrity Invariant:** A user can only write to `users/{userId}` if `request.auth.uid == userId`.
4. **Driver Booking Authority Invariant:** Only the ride's driver (`driverId == request.auth.uid`) can change a booking's status to `accepted` or `declined`.
5. **Passenger Booking Integrity Invariant:** Only the passenger (`passengerId == request.auth.uid`) can create a booking request (with status `pending`), and seats requested must be >= 1.
6. **Ride Driver Authority Invariant:** Only the driver who created the ride (`driverId == request.auth.uid`) can update or cancel their ride.
7. **Contact Information Privacy Invariant:** Phone numbers are only readable by users with a confirmed booking relationship on that ride (the driver and the passenger of the accepted booking).
8. **Rating Authenticity Invariant:** A rating can only be created by an authenticated user who was a confirmed participant of the ride (`fromUserId == request.auth.uid`).
9. **Private Messaging Boundary Invariant:** A chat message can only be read by its sender or recipient (`senderId == request.auth.uid || receiverId == request.auth.uid`).
10. **Notification Privacy Invariant:** Notifications can only be read or modified by the user they are addressed to (`userId == request.auth.uid`).

---

## 2. The "Dirty Dozen" Threat Payloads

1. **Payload 1 (Domain Bypass):** Sign-in with `hacker@gmail.com` attempts to read `rides` or `users`. Expected: `PERMISSION_DENIED`.
2. **Payload 2 (Name Modification Attack):** User `uid_123` attempts to update `users/uid_123` changing `name` from "Nikhil Singh" to "Fake Student". Expected: `PERMISSION_DENIED`.
3. **Payload 3 (Profile Usurpation Attack):** User `uid_123` attempts to create or overwrite `users/uid_456`. Expected: `PERMISSION_DENIED`.
4. **Payload 4 (Booking Self-Acceptance Attack):** Passenger `uid_pass` creates a booking request on `ride_1` with `status: "accepted"`. Expected: `PERMISSION_DENIED`.
5. **Payload 5 (Unrelated User Booking Decision):** User `uid_stranger` attempts to change `bookings/b_1` status to `accepted`. Expected: `PERMISSION_DENIED`.
6. **Payload 6 (Ride Hijacking Attack):** User `uid_stranger` attempts to modify or delete `rides/r_1` owned by `driver_1`. Expected: `PERMISSION_DENIED`.
7. **Payload 7 (Negative Seat Allocation Attack):** User creates a ride with `seatsRemaining: -5` or books `seatsRequested: 0`. Expected: `PERMISSION_DENIED`.
8. **Payload 8 (Eavesdropping Chat Attack):** User `uid_stranger` attempts to query or read `messages` where neither sender nor receiver is `uid_stranger`. Expected: `PERMISSION_DENIED`.
9. **Payload 9 (Notification Snooping Attack):** User `uid_123` attempts to read `notifications` belonging to `uid_456`. Expected: `PERMISSION_DENIED`.
10. **Payload 10 (Rating Identity Spoof Attack):** User `uid_123` submits a rating with `fromUserId: "uid_456"`. Expected: `PERMISSION_DENIED`.
11. **Payload 11 (Oversized Payload / Resource Exhaustion Attack):** Attacker sends a 500KB text payload to `messages`. Expected: `PERMISSION_DENIED`.
12. **Payload 12 (Ghost Field Injection Attack):** Attacker submits a user profile update injecting `isAdmin: true` or `verifiedRole: superuser`. Expected: `PERMISSION_DENIED`.
