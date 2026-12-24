# Dolancer: what we need from the backend

Backend: the backend team's `main` at `78eb657` (assignX-backend). Everything below was checked against that commit's controllers, DTOs (global `ValidationPipe` with `whitelist` + `forbidNonWhitelisted`, so any extra body or query field is a 400), guards and services. Updated 2026-12-24.

## What already works against main

The app uses these routes as main has them, with no changes needed on the backend:

| Route | Used for |
| --- | --- |
| `POST /auth/request-code`, `POST /auth/verify-code` | Email code sign-in (`{ email, purpose }`, `{ email, code, purpose }`) |
| `POST /auth/register` (no password) | Doer signup right after a new email is verified: `{ email, role: "DOER", fullName, phoneE164, dateOfBirth, timezone, fields, subCategories, experienceTier, yearsExperience }` |
| `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me` | Session restore and sign-out (`{ refreshToken }`) |
| `PUT /users/me/personal-info` | Saving the doer's name and WhatsApp number (`{ fullName, phoneE164 }`) |
| `GET /doer/projects?bucket=&limit=&cursor=`, `GET /doer/projects/:id` | Work list (every page is read) and the task page |
| `GET /doer/readiness`, `GET /doer/verification`, `GET /doer/training` | Setup checklist, verification state, training list |
| `GET /notifications`, `PATCH /notifications/:id/read`, `PATCH /notifications/read-all` | Alerts |
| `GET /chat/inbox`, `GET /projects/:id/chat`, `GET/POST /projects/:id/internal-messages`, `POST /projects/:id/chat/attachments`, `GET /projects/:id/chat/attachments/:attachmentId` | Supervisor chat (internal channel) |
| Socket.IO `/chat` with `auth: { token }`: `chat:join`, `chat:leave`; listens to `message:new`, `message:updated`, `message:removed`, `project:updated`, `chat:access-revoked`, `notification:new`, `chat:error` | Live chat and project updates |
| `GET /tickets`, `GET /tickets/:id`, `POST /tickets` (`{ subject, issueType, description, projectId?, projectTitle? }`) | Support tickets |

Until the doer profile routes exist, the app reads the doer's name, phone, skills, level and portfolio from `GET /auth/me` (`doerProfile`), and uses its own category list (same slugs as signup stores).

## Top priority

1. **Remove the seeded fake records (FND-008, NT-001, SUP-001).** Still on main: `notifications.service.ts` creates four demo notifications (a client called "Arjun Mehta", milestones, a GST invoice) for any account with none, and `tickets.service.ts` creates a demo ticket ("Figma Component Tokens...", "E-Commerce Mobile App") for any account with no tickets. Every new doer sees these as real. The app cannot tell them apart, so it does not try to hide them.
2. **Doer profile routes (DO-001).** Main has no `GET/PATCH /doer/profile`, `PUT /doer/profile/country` or `POST /doer/terms/accept` (all 404). Today the app reads from `/auth/me` and saves name and phone through `/users/me/personal-info`, so these are lost until DO-001 ships: WhatsApp as a separate number, country, availability changes, skill edits after signup, and the Terms and Privacy acceptance (`termsAcceptedVersion` exists on `doer_profiles` but nothing sets it).

## Sign-in and accounts

3. **AUTH-002:** main has no `POST /auth/signup` and no signup token. The app signs doers up with passwordless `POST /auth/register` instead (verified email, 30 minute window, `role: "DOER"`). Please add to `RegisterDto`, or to the planned signup route: `whatsappE164`, `country`, `termsVersion`, `privacyVersion`, `referralCode`, and either `acceptIpAndConfidentiality: true` or a statement that accepting `termsVersion` records the IP and confidentiality consent (FR-DO-018). None of these are sent today because each would be a 400. The app keeps the AUTH-002 token path, so it works the day the route ships.
4. **AUTH-001:** a field for the captcha token on `POST /auth/request-code` (for example `captchaToken`). `RequestCodeDto` has only `email` and `purpose`, so the app sends no token and the Turnstile widget is off.
5. **AUTH-003:** HttpOnly cookie sessions. `POST /auth/refresh` and `/auth/logout` need `{ refreshToken }` in the body (an empty body is a 400), so the refresh token stays in sessionStorage until then. Refresh answers `{ accessToken }` only; the app keeps using the same refresh token.
6. **AUTH-005:** 2FA is hidden in the live app. `/auth/2fa/validate` needs `{ email, code, tempToken }`, and OTP sign-in never asks for the code. Ship the `challengeId` flow and a server-drawn QR, or drop 2FA.
7. **AX-005:** `verifyCode` refuses any non-ACTIVE user and `JwtAuthGuard` rejects suspended accounts, so a suspended doer never reaches the read-only view the app already has.
8. **Google sign-in:** `POST /auth/social` requires `{ provider, idToken }` and answers 501. The app sends nothing and shows "coming soon" until server-side ID token checks ship.

## Doer endpoints still missing on main

Main has only the five read routes above under `/doer`. The app calls the rest with the exact ticket shapes. Nest's 404 "Cannot GET ..." is shown as "This is not available yet" (or as an empty list where noted), and the app picks the route up by itself once it exists.

- **DO-001** profile, see item 2.
- **DO-002** `POST /doer/portfolio` (JSON link or multipart file), `DELETE /doer/portfolio/:id`, `GET /doer/portfolio/:id/file` returning `{ url }`. Signup still asks for a work sample; on main it is not stored (signup does not fail because of it).
- **DO-003** `PUT /doer/availability`.
- **DO-004** `GET /doer/readiness` is on main. Please also add the `resume` status (item 14) and real training counts once modules exist.
- **DO-005** verification uploads and submit: `POST /doer/verification/documents`, `POST /doer/verification`. **DO-006** payout methods: `GET/POST /doer/payout-methods`, `POST /doer/payout-methods/check`, `POST /doer/payout-methods/code`, `POST /doer/payout-methods/:id/primary`. `GET /doer/verification` is on main but always returns `documents: []`, `submittedAt: null`, `rejectedReason: null`.
- **DO-007** offers: `GET /doer/offers`, accept, decline (`{ reason }`), `GET /doer/offers/:id/attachments/:fileId` returning `{ url }`. Shown as "no offers" until then.
- **DO-008** open pool `GET /doer/pool`, `POST /doer/pool/:id/claim`. Shown as empty until then.
- **DO-009** project actions: `POST /doer/projects/:id/start`, `POST /doer/projects/:id/submit`, `PUT /doer/projects/:id/stage-note` with `{ note }` (keep `percent` optional; the app no longer sends it, PRD §10.5). Main always returns `started: false`, so live work reads as "not started", and Start says "not available yet".
- **DO-010** `GET /doer/earnings` with the `fy` object and `method { kind, label }`; statements return `{ url }`; TDS certificates `[{ fy, quarter, available, url }]`. The earnings card and payouts page show their error state until then.
- **DO-011** `GET /doer/level` (the app shows level, completed count and average rating from `/auth/me` meanwhile; recent ratings are empty). **DO-012** `GET /doer/referrals` (see item 15). **DO-013** `GET /doer/training/:id`, `POST .../grade`, `POST .../complete` (main's list is always empty, so these are not reached yet).
- **SUB-001** `GET /config/categories`. The app uses its local list with the same slugs (`writing-content`, `logo-design`) for now.
  - **Proposed change to SUB-001:** accept free-text doer skills, or the app keeps "add your own skill" as a device-only note that offers never use.

## Support and notifications

9. **SUP-001:** ticket messages, `reference`, replies (`POST /tickets/:id/messages`) and the `{ category, subject, body }` create body. The app sends today's `CreateTicketDto` and reads `ticket.id` from today's response or `id` from SUP-001's. Replies say "not available yet".
10. **SUP-002:** `POST /public/contact` with `{ brand: "dolancer", name, email, subject, message, projectId, website }`. Until then the form says to email support.
11. **NT-006:** doer notification preferences. `/users/me/notification-preferences` is `@Roles(CLIENT)`, so doers get 403 and the card says the settings are not available yet. The app sends `{ email, push }`.
12. **NT-001 / PRJ-011:** main emits `notification:new` (chat messages only) and `project:updated` on project rooms. Still missing: `offer:new`, `offer:withdrawn`, `offer:expired`, and an event for changes to the doer's own part (working link, payout), for example `doer-project:updated`. The app polls meanwhile (offers every 30 s, alerts and the inbox every 60 s). **NT-004** web push is not started.
13. **CH-004** is done on main: the inbox now makes one `GET /chat/inbox` request instead of one per project. Read markers (`POST /projects/:id/chat/read`) are not used by the app yet.

## New asks (client round, 2026-12-20)

14. **Resume or portfolio, reviewed by the quality team.** Not on main. Sent from the verification screen right after the photo ID. At least one of a file or a link. Until then the step reads "not sent" and sending says "not available yet".
    - `GET /doer/resume` returns `{ status: "none" | "under_review" | "approved" | "changes_requested", file: { name, size } | null, links: string[], reviewerNote: string | null }`. Please also add the same `resume` object (or `resumeStatus`) to **DO-004** `GET /doer/readiness`.
    - `POST /doer/resume` (multipart, field `file`): PDF, JPG or PNG only, one file, max 5 MB, not empty. Check the magic bytes (`%PDF-`, `FF D8 FF`, `89 50 4E 47`) against the extension, reject mismatches, sanitise the file name, and run a virus scan before it can be reviewed. Store privately; reviewers open it only through short-lived signed URLs. Sets status to `under_review`.
    - `PUT /doer/portfolio-links` with `{ links: string[] }`: up to 3, each `https://` only, max 300 characters, validated server-side. Sets status to `under_review`.
    - The quality team approves or asks for changes with a note; notify the doer either way. Under review counts as done for setup.
15. **Referrals, 20% for the first 3 tasks.** Not on main. Extend **DO-012** `GET /doer/referrals` with `ratePct` (20), `taskLimit` (3) and, per invitee, `tasksCompleted` (0 to 3) and `earnedInrMinor` (paise). The referrer earns 20% of what Dolancer earns on each of the referred doer's first 3 completed tasks, credited with the next payout. New invitee status `tasks_done` once all 3 count.
16. **Doer reviews the supervisor.** Not on main. `GET /doer/projects/:id/supervisor-review` returning `{ rating, comment, createdAt }` or 404, and `POST /doer/projects/:id/supervisor-review` with `{ rating: 1-5, comment: string | null }` (max 500 chars), allowed once per completed project. Visible to the quality team only. On main the GET 404 reads as "not rated yet", so the card offers the form and sending says "not available yet".
17. **Chat monitoring.** The app shows a notice when a draft has an abusive word (list in `src/lib/abuse-words.ts`) but never blocks. Please flag such messages server-side for the quality team (main screens for contact details and identity only).
18. **Public contact form.** Signed out, the marketing contact form (not changed in this round) posts to `/public/contact`, which main does not have, so it now says "not available yet". Its body today is `{ name, email, category, subject, message }`, not the SUP-002 body in item 10 (`publicContactBody` in `src/features/tickets/api.ts` builds that one); the marketing form needs a follow-up when SUP-002 ships. Signed in, it opens a ticket, which works on main; its own check allows a 4-character subject while `CreateTicketDto` needs 5, so `openTicket` now refuses a subject under 5 or a message under 10 characters before sending instead of letting it reach a 400.
