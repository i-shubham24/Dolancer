# Dolancer: what we need from the backend

Backend: the platform backend repository at `546768d`. The shapes the app uses come from `documentation/backend-audit/backend-tickets.md`. This file lists only what is still missing, or where a ticket's shape needs a change. Updated 2026-12-17.

## Top priority

1. **Remove the seeded fake records (FND-008, NT-001, SUP-001).** `notifications.service.ts` creates demo notifications (a client called "Arjun Mehta", client milestones) for any account with none, and `tickets.service.ts` creates a demo ticket ("Figma Component Tokens...", "E-Commerce Mobile App") for any account with no tickets. Every new doer would see these as real. The app cannot tell them apart, so it does not try to hide them.

## Sign-in and accounts

2. **AUTH-002:** `surface: "dolancer"` on request-code and verify-code; `signupToken` + `expiresInSeconds` for a new email; `POST /auth/signup` with `Authorization: Signup <token>`. Until then a new email gets "Creating a new account with an email code is not available yet." The app keeps the token in sessionStorage with its expiry so a reload during onboarding works.
   - **Proposed change to AUTH-002:** record the IP-assignment and confidentiality consent (FR-DO-018) at signup. The planned body has no field for it, so the app does not send `acceptIpAndConfidentiality` (it would be a 400). Either add `acceptIpAndConfidentiality: true` to the body, or state that accepting `termsVersion` records it (the Terms contain the IP and confidentiality clauses). The app calls signup only after the 18+, Terms and Privacy ticks are given.
3. **AUTH-001:** a field for the captcha token on `POST /auth/request-code` (for example `captchaToken`). `RequestCodeDto` has only `email` and `purpose`, and extra fields are a 400, so the app sends no token and the Turnstile widget is off.
4. **AUTH-003:** HttpOnly cookie sessions. The refresh token stays in sessionStorage until then.
5. **AUTH-005:** 2FA is hidden in the live app. `/auth/2fa/validate` needs `{ email, code, tempToken }` and never checks the temp token, and OTP sign-in never asks for the code. Ship the `challengeId` flow and a server-drawn QR, or drop 2FA.
6. **AX-005:** `verifyCode` refuses any non-ACTIVE user, so a suspended doer never reaches the read-only view the app already has.

## Doer endpoints (none exist yet)

The app calls these with the exact ticket shapes:

- **DO-001** `GET/PATCH /doer/profile` (`whatsappE164`, `fields` and `subCategories` as config slugs, `portfolio`), `PUT /doer/profile/country`, `POST /doer/terms/accept`.
  - The app is India only for now (see `docs/ROUND2-STATUS.md`, Decisions). Please return `COUNTRY_NOT_SUPPORTED` for other countries, as the ticket suggests.
- **DO-002** `POST /doer/portfolio` (JSON link or multipart file), `DELETE /doer/portfolio/:id`, `GET /doer/portfolio/:id/file` returning `{ url }`.
- **DO-003** `PUT /doer/availability`.
- **DO-004** `GET /doer/readiness`.
- **DO-005** verification; **DO-006** payout methods.
- **DO-007** offers, including `GET /doer/offers/:id/attachments/:fileId` returning `{ url }`; decline body `{ reason }`.
- **DO-008** open pool. A 404 is treated as "no pool yet"; other errors are shown.
- **DO-009** projects, with `workingLink` on the list and detail rows. The app no longer calls a separate `/working-link` endpoint.
  - **Proposed change to DO-009:** keep `percent` optional on `PUT .../stage-note`. The app sends `{ note }` only, because the doer app no longer shows or sets a percentage (PRD §10.5).
- **DO-010** earnings with the `fy` object and `method { kind, label }`; statements return `{ url }`; TDS certificates `[{ fy, quarter, available, url }]`.
- **DO-011** level, **DO-012** referrals (`invitees`), **DO-013** training.
- **SUB-001** `GET /config/categories`. Until then onboarding uses the app's local list with SUB-001-style slugs (`writing-content`, `logo-design`).
  - **Proposed change to SUB-001:** accept free-text doer skills, or the app keeps "add your own skill" as a device-only note that offers never use (the app says so).

## Support and notifications

7. **SUP-001:** ticket messages, `reference`, and the `{ category, subject, body }` create body. The app sends today's `CreateTicketDto` (`subject`, `issueType`, `description`, `projectId`, `projectTitle`) and reads `ticket.id` from today's response or `id` from SUP-001's. Replies show "not available yet" on 404. Switch the create body when SUP-001 ships.
8. **SUP-002:** `POST /public/contact` with `{ brand: "dolancer", name, email, subject, message, projectId, website }`. Until then the form says to email support.
9. **NT-006:** doer notification preferences. `/users/me/notification-preferences` is `@Roles(CLIENT)`, so doers get 403 and the card says the settings are not available yet. The app sends `{ email, push }`.
10. **NT-001 / PRJ-011:** socket events `notification:new`, `offer:new`, `offer:withdrawn`, `offer:expired`, `doer-project:updated`. The app polls every 30 s until then. **NT-004** web push is not started.
11. **CH-004:** `GET /chat/inbox`. Until then the inbox asks each project for its newest message (`limit=1`), one request per project.

## New asks (client round, 2026-12-20)

12. **Resume or portfolio, reviewed by the quality team.** Sent from the verification screen right after the photo ID; replaces the old ask to reuse **DO-002**. At least one of a file or a link.
    - `GET /doer/resume` returns `{ status: "none" | "under_review" | "approved" | "changes_requested", file: { name, size } | null, links: string[], reviewerNote: string | null }`. Please also add the same `resume` object (or `resumeStatus`) to **DO-004** `GET /doer/readiness`.
    - `POST /doer/resume` (multipart, field `file`): PDF, JPG or PNG only, one file, max 5 MB, not empty. Check the magic bytes (`%PDF-`, `FF D8 FF`, `89 50 4E 47`) against the extension, reject mismatches, sanitise the file name, and run a virus scan before it can be reviewed. Store privately; reviewers open it only through short-lived signed URLs. Sets status to `under_review`.
    - `PUT /doer/portfolio-links` with `{ links: string[] }`: up to 3, each `https://` only, max 300 characters, validated server-side. Sets status to `under_review`.
    - The quality team approves or asks for changes with a note; notify the doer either way. Under review counts as done for setup.
13. **Referrals, 20% for the first 3 tasks.** Extend **DO-012** `GET /doer/referrals` with `ratePct` (20), `taskLimit` (3) and, per invitee, `tasksCompleted` (0 to 3) and `earnedInrMinor` (paise). Rule: the referrer earns 20% of what Dolancer earns on each of the referred doer's first 3 completed tasks, credited with the next payout. New invitee status `tasks_done` once all 3 count. The old fixed `bonusInrMinor` is no longer read.
14. **Doer reviews the supervisor.** New `GET /doer/projects/:id/supervisor-review` returning `{ rating, comment, createdAt }` or 404, and `POST /doer/projects/:id/supervisor-review` with `{ rating: 1-5, comment: string | null }` (max 500 chars), allowed once per completed project. Visible to the quality team only, never to the client.
15. **Chat monitoring.** The app shows a notice when a draft has an abusive word (list in `src/lib/abuse-words.ts`) but never blocks. Please flag such messages server-side for the quality team.
