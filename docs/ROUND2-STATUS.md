# Dolancer round 2 status

Date: 2026-12-17. Backend read: `assignX-backend` 546768d (read only). Brief: `AssignX Supervisor/docs/handoff/DOLANCER-ROUND2-PROMPT.md`.

`npm run verify` passes (typecheck, lint, 28 tests, secret scan, copy guard, build). Changes are uncommitted.

Not done: the live smoke test against the backend (rule 5), because Docker is not available on this machine. No browser walkthrough either.

Status key: **Fixed** = done in the app. **Blocked** = the app is ready with the ticket's shape, waiting on the backend ticket named. **Decision** = needs a product call (see Decisions).

## Original gaps (DL)

| ID | Status | Where (file:line) | Note |
|---|---|---|---|
| DL-01 OTP sign-up | Blocked (AUTH-002) | `src/features/auth/api.ts:36`, `:65`, `:209`, `:244`; `src/lib/api-client.ts:167` | Sends `{email,purpose}` only. A new email without `signupToken` gets an honest "not available yet". Token kept with expiry for reload. |
| DL-02 cross-surface block | Fixed (app) / Blocked (AUTH-002 `surface`) | `src/features/auth/api.ts` role check, `src/lib/api-client.ts` `isDoerRole` | Unchanged this round; server still issues tokens to any role. |
| DL-03 onboarding fields | Fixed (app) / Blocked (DO-001, DO-002, SUB-001) | `src/features/auth/CountryOnboardingPage.tsx:50`, `:134-160`, `:199-203`, `:401` | Sub-categories required, WhatsApp E.164, portfolio link or file (PDF, image, doc, 25MB). |
| DL-04 IP + confidentiality consent | Blocked (AUTH-002, proposed change) | `src/features/auth/CountryOnboardingPage.tsx:414`; `src/features/auth/api.ts:209`, `:240` | Ticks now on the onboarding page and required. Field dropped from the body (would be a 400); see BACKEND-ASKS item 2. |
| DL-05 government photo ID | Fixed | `src/features/verification/api.ts` | Unchanged. |
| DL-06 UPI or bank | Blocked (DO-006) | `src/features/verification/api.ts` | Unchanged. |
| DL-07 chat ownership | Fixed | `src/features/chat/api.ts`; tests `src/__tests__/compliance.test.ts:40-110` | Test fixtures now follow `chat.serializer.ts` (own label null, "Design Expert", "Supervisor"). |
| DL-08 held states | Fixed | `src/features/chat/api.ts`; test uses `heldReason: "contact_details"` | |
| DL-09 notifications mapping | Fixed (app) / Blocked (DLN-06) | `src/features/notifications/api.ts` | Fake seeded records are a backend ask. |
| DL-10 availability | Blocked (DO-003) | `src/features/dashboard/api.ts` | Unchanged. |
| DL-11 offer details | Blocked (DO-007) | `src/features/pool/ClaimDrawer.tsx:18`, `:241`; `src/features/pool/api.ts:225` | Attachments shown once, open via signed URL. |
| DL-12 reconfirm per project | Blocked (DO-007, DO-008) | `src/features/pool/api.ts:170` | Unchanged; matches the DO-007 accept body. |
| DL-13 stage note | Blocked (DO-009) | `src/features/work/api.ts`, `src/features/work/LifecycleActions.tsx:57` | Sends `{note}`; percent removed (DLN-09). |
| DL-14 backend enums | Fixed | `src/api/adapters.ts` | Now also accepts SUB-001 category slugs. |
| DL-15 TDS ₹50,000 | Fixed | `src/lib/fy.ts:38`; copy guard test in `src/__tests__/compliance.test.ts` | Unused client-side TDS calculator removed; the app shows backend figures only. |
| DL-16 gross/TDS/net, certs, statement | Blocked (DO-010) | `src/features/earnings/api.ts:60`, `:72`, `:125`; `src/features/payouts/api.ts:174`; `src/features/payouts/PayoutsPage.tsx:285`, `:375`, `:418` | Reads `fy` object, `method{kind,label}`; certificate link only when `available`; statement opens the signed URL, otherwise says so and downloads the local list. |
| DL-17 pending explainer | Fixed | `src/features/payouts/PayoutsPage.tsx` | Unchanged. |
| DL-18 referral bonus | Blocked (DO-012, AUTH-002) | `src/features/referrals/ReferPage.tsx:40` | Reads `invitees{displayName,joinedAt,status}`; rejected and bad rows skipped. |
| DL-19 level + rating | Blocked (DO-011) | `src/features/profile/api.ts:30`; `src/features/profile/ProfilePage.tsx` | Reads `projectsCompleted`, `recentRatings{projectLabel,stars,source}`. |
| DL-20 training | Blocked (DO-013) | `src/features/training/*` | Unchanged. |
| DL-21 suspended | Blocked (AX-005) | `src/routes/ProtectedRoute.tsx` | Backend refuses non-ACTIVE sign-in. |
| DL-22 operator + money | Fixed | `src/features/marketing/HowMoneyWorks.tsx` | Unchanged. |
| DL-23 fake stats | Fixed | (files deleted in round 1) | |
| DL-24 categories | Fixed | `src/features/skills/catalog.ts` | Slugs added for SUB-001. |
| DL-25 legal pages | Fixed (app) / Decision (company details) | `src/features/marketing/content.ts:155`, `:164`; `src/features/marketing/legal-documents.ts:20`; `.env.example` | No empty CIN, address or WhatsApp in legal text; city from `VITE_JURISDICTION_CITY`. Real CIN, address and city must be set at deploy. |
| DL-26 contact + tickets | Fixed (app) / Blocked (SUP-001) | `src/features/tickets/api.ts:133`, `:196`, `:222`; `src/features/tickets/TicketPage.tsx:150`; `src/features/tickets/TicketsPage.tsx` | Reads `{ticket}` from today's response, shows the description as the first message, no failure after a successful create, bad rows skipped. |
| DL-27 httpOnly sessions | Blocked (AUTH-003) | `src/lib/api-client.ts` | Refresh token still in sessionStorage. |
| DL-28 2FA | Blocked (AUTH-005) | `src/features/auth/api.ts:468`; `src/features/profile/ProfilePage.tsx:459` | Hidden in the live app; QR drawn locally from `otpAuthUrl` in demo. |
| DL-29 live offers | Blocked (NT-001, PRJ-011) | `src/features/pool/queries.ts` | 30 s polling. |
| DL-30 push + preferences | Blocked (NT-006, NT-004) | `src/features/notifications/api.ts:138`, `:151`; `src/features/profile/ProfilePage.tsx` | 403 shows "not available yet" with switches off; body `{email,push}`. |
| DL-31 analytics | Fixed | `src/lib/analytics.ts:4`, `:90`, `:108` | Beacon to `VITE_ANALYTICS_ENDPOINT` (https only, no identifiers). |
| DL-32 India only | Decision (default applied) | `src/features/auth/CountryOnboardingPage.tsx:50` | Country fixed to India. |
| DL-33 no page walls | Fixed | `src/features/onboarding/steps.ts` | Unchanged. |
| DL-34 admin route | Fixed | (removed in round 1) | |
| DL-35 doer code label | Fixed | `src/features/chat/api.ts` | |
| DL-36 tests | Fixed | `src/__tests__/compliance.test.ts` | Invented fixtures replaced; 28 tests, each fixture names its source (serializer, DTO or ticket). |
| DL-37 config categories | Blocked (SUB-001) | `src/features/skills/api.ts:46`, `:66` | Slugs both ways. |
| DL-38 Turnstile | Fixed (app) / Blocked (AUTH-001) | `src/features/auth/api.ts:36`; `src/features/auth/SignInPage.tsx`; `src/features/tickets/TicketsPage.tsx` | No `captchaToken` sent; widget off until the DTO has a field. |
| DL-39 demo decline | Fixed | `src/features/pool/api.ts` | |

## New gaps (DLN)

| ID | Status | Where (file:line) | Note |
|---|---|---|---|
| DLN-01 onboarding unreachable | Fixed (app) / Blocked (AUTH-002) | `src/routes/ProtectedRoute.tsx:83`; `src/routes/index.tsx:153`; `src/lib/api-client.ts:167` | Signup-token users reach onboarding; token survives reload until expiry. |
| DLN-02 consent not given | Fixed | `src/features/auth/CountryOnboardingPage.tsx:414`; `src/features/auth/api.ts:240`, `:244` | No call without all three ticks; test proves nothing is sent. |
| DLN-03 readiness contract | Fixed (app) / Blocked (DO-004) | `src/features/dashboard/api.ts:97` | `eligibleForOffers` decides; training never gates. |
| DLN-04 working link | Fixed (app) / Blocked (DO-009) / Decision | `src/features/work/api.ts:118` | Read from the row's `workingLink`; separate endpoint dropped. |
| DLN-05 profile and skills writes | Fixed (app) / Blocked (DO-001) | `src/features/auth/api.ts:407`; `src/features/skills/api.ts:46`, `:66` | `whatsappE164`; fields and sub-categories as slugs; a field no longer selects all its sub-categories. |
| DLN-06 seeded fake records | Blocked (FND-008, NT-001, SUP-001) | `docs/BACKEND-ASKS.md` item 1 | Top priority ask; not hidden in the app. |
| DLN-07 wrong id in links | Fixed | `src/features/payouts/PayoutsPage.tsx:252`, `:491`; `src/features/dashboard/FinanceCards.tsx:124`; `src/features/dashboard/DashboardPage.tsx:205`; `src/features/messages/MessagesPage.tsx:121`; `src/features/marketing/ContactForm.tsx:34` | Links use the doer's part id; titles keyed by project id. |
| DLN-08 attachments x3 | Fixed (app) / Blocked (DO-007) | `src/features/pool/ClaimDrawer.tsx:18`, `:241`; `src/features/pool/api.ts:225` | Shown once, with download. |
| DLN-09 percent progress | Fixed | `src/lib/status.ts:99`; `src/features/work/LifecycleActions.tsx:57`; `src/features/dashboard/UpNextCard.tsx:85`; `src/features/work/WorkCard.tsx`; `src/features/marketing/WorkflowDemo.tsx:197` | Stage names instead of percentages; demo no longer bumps a percent. |
| DLN-10 planned-shape mismatches | Fixed (app) / Blocked (DO-007, 010, 011, 012, SUP-001, SUP-002) | `src/features/pool/api.ts:220`; `src/features/earnings/api.ts:72`; `src/features/payouts/api.ts:174`; `src/features/profile/api.ts:30`, `:97`, `:130`; `src/features/referrals/ReferPage.tsx:40`; `src/features/tickets/api.ts:257`; `src/features/marketing/ContactForm.tsx:98` | Decline `{reason}`, earnings `fy`, payout `method`, certs, signed statement URL, level, portfolio link/file, referrals `invitees`, public contact SUP-002 body. Tickets keep today's DTO until SUP-001 ships. |
| DLN-11 analytics on reads | Fixed | `src/lib/analytics.ts:90`, `:108`; `src/features/profile/api.ts:62`; `src/features/verification/api.ts:83`; `src/features/pool/queries.ts:15`; `src/features/payouts/api.ts:161` | Events fire only on a real change; no placeholder zeros. |
| DLN-12 custom skills fake success | Fixed | `src/features/skills/SkillsPage.tsx:334` | Says "on this device only. Offers don't use it yet." |
| DLN-13 chat paging and inbox N+1 | Fixed (app) / Blocked (CH-004) | `src/features/chat/api.ts:217`, `:232`, `:383` | History follows `nextCursor` (100 per page, 10 pages max); inbox asks for 1 message per project. |

## Counts (52 IDs, each counted once by its main status)

- **Fixed:** 20. DL-05, 07, 08, 14, 15, 17, 22, 23, 24, 31, 33, 34, 35, 36, 39; DLN-02, 07, 09, 11, 12.
- **Fixed in the app, live use waits on a backend ticket:** 11. DL-02, 03, 09, 26, 38; DLN-01, 03, 05, 08, 10, 13.
- **Blocked by backend:** 18. DL-01, 04, 06, 10, 11, 12, 13, 16, 18, 19, 20, 21, 27, 28, 29, 30, 37; DLN-06.
- **Needs a decision (default applied):** 3. DL-25, DL-32, DLN-04.

## Decisions for the user

1. **India only (DL-32).** Applied: the country is fixed to India, because PAN, Indian bank or UPI and TDS rules only work for India. DO-001 should return `COUNTRY_NOT_SUPPORTED` for others. Say if other countries should come back.
2. **Working link (DLN-04).** Applied: the link comes from DO-009's `workingLink` on the project row. The extra `/working-link` endpoint is dropped from our asks.
3. **IP and confidentiality consent (DL-04).** The tick is required, but AUTH-002 has no field to store it. Pick: add `acceptIpAndConfidentiality` to AUTH-002, or treat Terms acceptance as the record.
4. **Turnstile (DL-38).** Off until AUTH-001 names a captcha field. Sign-up has no bot check until then.
5. **2FA (DL-28).** Hidden in the live app until AUTH-005. Keep it, or drop 2FA for doers.
6. **Own skills (DLN-12).** Kept as a device-only note with honest copy. Either SUB-001 accepts free text, or remove the feature.
7. **Company details (DL-25).** Set `VITE_COMPANY_CIN`, `VITE_COMPANY_ADDRESS`, `VITE_WHATSAPP_NUMBER` and `VITE_JURISDICTION_CITY` before launch; legal pages leave them out when empty.
