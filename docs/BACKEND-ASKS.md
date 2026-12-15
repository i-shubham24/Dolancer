# Dolancer Backend Contract Asks

This document lists the endpoints and payload changes Dolancer needs from `nitin612/assignX-backend` (`backend-tickets.md`) so live mode runs end to end with zero schema or security mismatches.

## 1. Authentication & Sessions
- **AUTH-002 (`/auth/request-code`, `/auth/verify-code`, `/auth/signup`):**
  - Support `surface: "dolancer"` on `request-code` and `verify-code` so cross-surface logins (`CLIENT` / staff attempting Dolancer login) are rejected server-side without revealing roles.
  - Return `{ verified: true, userExists: false, signupToken, expiresInSeconds }` when an OTP email is new, and implement `POST /api/v1/auth/signup` (`Authorization: Signup <signupToken>`) accepting `{ fullName, phoneE164, whatsappE164, dateOfBirth, country, timezone, termsVersion, privacyVersion, acceptIpAndConfidentiality, referralCode? }`.
  - Remove public `role` selection from `POST /auth/register` (FND-001).
- **AUTH-003 (HTTP-only Cookie Sessions):**
  - Issue `HttpOnly; Secure; SameSite=Lax` cookies on `/auth/verify-code`, `/auth/signup`, and `/auth/refresh` with rotating hashed refresh tokens and `X-CSRF-Token` support, so reloads keep the user signed in without browser token storage (NFR-011).
- **AUTH-005 / AUTH-006 (2FA & Google OAuth):**
  - Confirm whether authenticator 2FA and Google OAuth remain in V1 for doers. If kept, support `challengeId` + `code` on `/auth/2fa/validate`, add `POST /api/v1/auth/2fa/disable`, and wire server-side Google OAuth `/auth/google/start` & `/auth/google/callback`.

## 2. Doer Profile, Onboarding & Availability (`DO-001` – `DO-004`)
- `GET /api/v1/doer/profile`, `PATCH /api/v1/doer/profile`, `PUT /api/v1/doer/profile/country`, `POST /api/v1/doer/terms/accept`
- `POST /api/v1/doer/portfolio` (supports JSON `type: "link"` and multipart `type: "file"`), `DELETE /api/v1/doer/portfolio/:id`, `GET /api/v1/doer/portfolio/:id/file` (signed URL)
- `PUT /api/v1/doer/availability` with `{ availability: "available" | "busy" | "away" }` returning `{ availability, activeProjects, cap: 3, lockedReason }` and `422 AT_CAPACITY` when setting `available` at 3 active projects
- `GET /api/v1/doer/readiness` (non-blocking: training must never block offer eligibility)
- `GET /api/v1/config/categories` (`SUB-001` config-driven slugs & sub-categories)

## 3. Verification & Payouts (`DO-005`, `DO-006`, `DO-010`)
- `GET /api/v1/doer/verification`, `POST /api/v1/doer/verification/documents` (`type: "PAN" | "PHOTO_ID"`), `POST /api/v1/doer/verification` (`{ panNumber, panDocumentId, photoIdDocumentId, photoIdType }`)
- `GET /api/v1/doer/payout-methods`, `POST /api/v1/doer/payout-methods/check`, `POST /api/v1/doer/payout-methods/code` (email OTP), `POST /api/v1/doer/payout-methods`, `POST /api/v1/doer/payout-methods/:id/primary`
- `GET /api/v1/doer/earnings` (with per-payout `{ grossInrMinor, tdsInrMinor, netInrMinor, status }` and cumulative FY TDS over ₹50,000), `GET /api/v1/doer/earnings/statements/:fy`, `GET /api/v1/doer/earnings/tds-certificates`

## 4. Offers, Open Pool & Work Lifecycle (`DO-007` – `DO-009`, `working_link`)
- `GET /api/v1/doer/offers` (include `subCategory`, redacted `attachments`, `supervisor: { firstName }`, `offerExpiresAt`, `termsVersion`), `GET /api/v1/doer/offers/:id`, `POST /api/v1/doer/offers/:id/accept`, `POST /api/v1/doer/offers/:id/decline`, `GET /api/v1/doer/offers/:id/attachments/:fileId`
- `GET /api/v1/doer/pool`, `POST /api/v1/doer/pool/:listingId/claim` (accepting `{ acceptIpAndConfidentiality: true, termsVersion }`)
- `GET /api/v1/doer/projects`, `GET /api/v1/doer/projects/:projectDoerId`, `POST /api/v1/doer/projects/:projectDoerId/start`, `PUT /api/v1/doer/projects/:projectDoerId/stage-note` (`{ note }`), `POST /api/v1/doer/projects/:projectDoerId/submit`
- Dedicated workspace link access (`GET /api/v1/doer/projects/:projectDoerId/working-link`) returning `{ workingLink }` solely for the assigned doer's active project (satisfying BR-011 / AC-04 list redaction while allowing §10.5 workspace access).

## 5. Levels, Referrals, Training, Support & Notifications (`DO-011` – `DO-013`, `SUP-001`, `SUP-002`, `NT-001`)
- `GET /api/v1/doer/level` (returning `projectsCompleted`, `averageRating`, `level`, `recentRatings`)
- `GET /api/v1/doer/referrals` (returning `bonusInrMinor` in ₹100–₹200 range)
- `GET /api/v1/doer/training`, `GET /api/v1/doer/training/:id` (`videoUrl`, `attachments`, `requiredForProjects`, never `correctIndex`), `POST .../grade`, `POST .../complete`
- `GET/POST /api/v1/tickets`, `GET /api/v1/tickets/:id`, `POST /api/v1/tickets/:id/messages` (accepting `{ category, subject, body, projectId? }`), and `POST /api/v1/public/contact`
- `GET /api/v1/notifications`, `PUT /api/v1/users/me/notification-preferences`, Socket.IO events `notification:new`, `offer:new`, `offer:withdrawn`, `offer:expired`, `doer-project:updated`
