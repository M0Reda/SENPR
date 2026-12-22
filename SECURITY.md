# Security & account features (web app)

## First-time setup: secrets

Passwords and keys are **not** stored in `appsettings.json` any more. Put them in
`CourseManagementApi/appsettings.Local.json` (git-ignored — never commit it):

1. Copy `CourseManagementApi/appsettings.Local.example.json` to `appsettings.Local.json`.
2. Set your PostgreSQL password in both connection strings.
3. Set `JwtSettings:SecretKey` to a long random string (at least 32 characters).

Environment variables also work (e.g. `JwtSettings__SecretKey`, `ConnectionStrings__DefaultConnection`).
The API refuses to start if the JWT key is missing or too short.

## What is protected and how

| Area | What the app does |
|---|---|
| Sign-up | Public registration creates **Student** accounts only. Staff/Admin accounts are created by an Admin (*Admin → User Accounts*). |
| Passwords | BCrypt hashes; policy: 8+ chars with upper, lower, number and symbol. Changing a password signs out every device. |
| Brute force | 5 wrong passwords → account locked for 15 minutes. Auth endpoints are rate-limited to 10 requests/minute per IP (300/min for the rest of the API). |
| Sessions | 15-minute JWT access token kept **in memory only**. Refresh token in an **HttpOnly, SameSite=Strict** cookie, rotated on every use, stored as a SHA-256 hash; re-using an old refresh token ends all of that user's sessions. |
| Accounts | Admins can suspend/activate, unlock and reset passwords. Suspended users are signed out immediately. |
| Authorization | Role checks on every endpoint; advisors can only act on tickets and holds of **their own** advisees. |
| Audit | Sign-ins, failures, lockouts, password and account changes are recorded in `security_events` (*Admin → Security Log*), kept 180 days. |
| HTTP | CORS limited to the front-end origin; security headers (nosniff, frame-deny, CSP on API responses, referrer policy); HSTS + HTTPS redirect outside Development; Swagger and Hangfire disabled outside Development. |
| Secrets | DB password and JWT key live in `appsettings.Local.json` / environment variables, not in source control. |

## Features

- Notifications bell (advising decisions, removed holds, password/security events).
- *Account & Security* page: profile, personal email, change password.
- Admin: user accounts (search, filters, pagination, create, suspend, unlock, reset password), security log, live stats.
- Student results: **Print / Save as PDF**.
- Toast messages, loading skeletons, clearer error messages, mobile-friendly layout.
