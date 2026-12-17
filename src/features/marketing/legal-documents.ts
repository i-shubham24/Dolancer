import { CONTACT, operatorLine } from "./content";
import { LEGAL_PAGES, isLegalKind, type LegalKind } from "./legal-pages";

export { LEGAL_PAGES, isLegalKind, type LegalKind };

export interface LegalDocument {
  kind: LegalKind;
  version: string;
  title: string;
  content: string;
  effectiveAt: string | null;
}

const VERSION = "dolancer-tos-2026-12";
const EFFECTIVE_AT = "2026-12-15T00:00:00.000Z";
const PRIVACY_VERSION = "dolancer-privacy-2026-12";
const PRIVACY_EFFECTIVE_AT = "2026-12-15T00:00:00.000Z";
const OPERATOR = operatorLine();
/** A sentence only when the WhatsApp number is configured; never "WhatsApp: ." */
const WHATSAPP_SENTENCE = CONTACT.whatsapp ? ` WhatsApp: ${CONTACT.whatsapp}.` : "";

const TERMS = `# In short

- Dolancer is operated by ${CONTACT.operator} ("we", "us"). You receive private project offers through a supervisor. You do not bid, and you do not contact clients directly.
- Every offer shows the redacted brief, deadline and your fixed INR payout before you accept. You decide whether to accept any offer.
- You work in the company-owned workspace provided by your supervisor, never in personal accounts.
- Payouts are released within 24 hours of client approval, or by your supervisor after 14 days if the client does not respond after delivery. Tax deducted under Section 194J is itemised separately.
- You assign all intellectual property rights in project deliverables to ${CONTACT.operator} from creation.
- You work as an independent contractor, not as an employee.

The sections below are the full terms.

# 1. Who we are and what these terms cover

Dolancer (${CONTACT.brand}) is operated by ${OPERATOR}. By creating a Dolancer account you agree to these Terms of Service and to our Privacy Policy, Allowed Work rules, Payouts and Tax policy and Grievances process.

# 2. How Dolancer works

Clients submit projects through AssignX. We source, price and manage every project. A supervisor reviews the scope, sets your fixed INR payout (drawn from the 33% project doer pool), and sends the project as an offer to verified doers whose skills match it. You do not bid, you do not negotiate with clients, and you do not find your own clients here.

You work with your supervisor only. Clients see only a discipline label, never your name, location, level, payout or verification documents. You never receive the client's identity or the client's price.

# 3. Who can join

- You must be at least 18 years old and legally able to enter a contract.
- You must provide accurate and current information about yourself and your abilities.
- You may hold only one Dolancer account, in your own name.

We may refuse, suspend or remove an account where needed for safety, fraud prevention, legal compliance or quality, or for breaching these terms.

# 4. Signing in and keeping your account safe

You sign in with a one-time code sent to your email address (and optional authenticator verification where enabled). You are responsible for keeping your email and device secure and must tell us immediately if you suspect unauthorised access.

# 5. Verification before you earn

You can explore your dashboard right after signing up. Before you can receive project offers or be paid, you must verify your identity by providing:

- Your PAN card.
- A government-issued photo identity document (such as Aadhaar, passport, driving licence or voter ID).
- Your verified Indian bank account or UPI payout details in your own name.

Everything you submit must belong to you, be genuine, and be readable. Verification does not guarantee a minimum volume of offers.

# 6. Offers and active project limit

- Each offer states the discipline, sub-category, redacted brief, attachments, deadline, supervisor first name and your fixed INR payout before TDS.
- Accepting any offer is always your choice. Each time you accept an offer (direct offer or open pool), you reconfirm these confidentiality and intellectual property terms for that project.
- Unaccepted direct offers expire after 2 hours and may be withdrawn or offered to another doer.
- You may hold at most 3 active projects at any time. When all 3 slots are full, your availability switches to Busy automatically until an active project finishes.
- You may set your availability to Busy or Away at any time to manage or pause incoming offers.

# 7. Doing the work

- Perform the work yourself. Do not subcontract or share offers or files.
- Perform all work inside the company-owned workspace shared by your supervisor. Do not create or store client project files in personal accounts, because personal metadata can expose your identity.
- You may not mark work started until your supervisor provides the working workspace link (and completes any training module specifically required for that project).
- Keep all project communication inside the internal supervisor-doer thread. Files dropped in chat are not final submissions; submit completed work through the project page.
- Work outside the original brief requires your supervisor's written agreement first.

# 8. Review, revisions, delivery and approval

Your supervisor checks every submission against the brief before delivery. If changes are needed within the original brief, you revise and resubmit through the project workbench.

Once your supervisor approves and delivers the work to the client:

- Payout is released within 24 hours of client approval.
- If a client does not respond after delivery, your supervisor releases your payout after 14 days.

If a client is refunded because work you delivered was substantially deficient, your payout for that project may be reduced or withheld. You will be told the reason in writing and given an opportunity to respond.

# 9. Earnings and tax

All payouts are made in INR to your verified Indian bank account or UPI ID via RazorpayX. Each offer states your fixed gross payout before tax. Your share comes from the 33% project doer pool, agreed before you accept.

Where required by Indian law, we deduct tax at source (including Section 194J TDS at 10% once cumulative payments in a financial year exceed ₹50,000) and provide quarterly TDS certificates and annual financial-year statements showing gross payout, TDS withheld and net payout separately.

# 10. Levels and ratings

Your level (Level 1, Level 2 or Level 3) depends on your completed projects and average ratings from clients and supervisors (Level 2 requires 10 completed projects and a 4.0 average rating; Level 3 requires 30 completed projects and a 4.0 average rating). Levels unlock priority on offers and complex briefs. Quality drops below standard (for example under 3.5 across the last 10 projects) may trigger a level review or reduction.

# 11. Referrals

You earn the referral cash bonus displayed on your Referrals page (configured between ₹100 and ₹200) when someone you invite joins with your code, completes verification, and has their first project approved. Bonuses credit to your available balance, pay out with your next payout, and count toward cumulative financial-year earnings and TDS. Self-referrals and duplicate accounts (matched by phone, PAN hash, bank details or device fingerprint) are rejected.

# 12. Your relationship with us

You are an independent contractor, not an employee, agent or partner of ${CONTACT.operator}. You choose whether to accept any offer and choose your own working hours and equipment. You are responsible for your own tax filings and compliance.

# 13. Confidentiality and anonymity

Everything you view on Dolancer, including project briefs, attachments, workspaces and messages, is strictly confidential during and after your work.

Clients see you only by your discipline label. You must never disclose your name, location, contact details, education, experience level, payout or the fact that you work through Dolancer to any client, nor attempt to identify or contact a client off-platform. Chat messages are automatically screened by AI for contact details and identity reveals and reviewed by a human supervisor when flagged. Breaching anonymity or moving work off-platform is grounds for immediate removal.

# 14. Intellectual property

You retain ownership of pre-existing general tools and methods you owned independently before the project.

You assign to ${CONTACT.operator} all intellectual property rights in everything you create for a project, with effect from creation and in exchange for the payment due for that project. You waive any moral rights in that work to the extent permitted by law. You warrant that everything you deliver is original work created by you, that you have full authority to assign it, and that it does not infringe third-party rights. You may not display or publish project deliverables in a public portfolio without our prior written permission.

# 15. Prohibited conduct

- Taking on academic, coursework, examination or unauthorised security-testing work prohibited by Allowed Work.
- Contacting or attempting to identify clients, or moving work or payments outside Dolancer.
- Submitting plagiarised or fabricated work, holding duplicate accounts, or misrepresenting identity or abilities.
- Manipulating ratings, referrals, payouts or interfering with platform security.

# 16. Suspension and removal

We may suspend an account (leaving the dashboard read-only without new offers while existing work concludes under supervisor direction) or permanently remove it for breaching these terms. If we remove an account, we still pay any cleared, undisputed balance owed to you. We retain an irreversible one-way hash of your PAN indefinitely so a removed account cannot re-register.

You may ask support to close your account once active commitments are completed or handed back. Sections on confidentiality, intellectual property, tax, disputes and liability survive closure.

# 17. Liability limits

We operate Dolancer with reasonable skill and care. To the extent permitted by law, ${CONTACT.operator} is not liable for indirect or consequential loss, and our total liability for any project is limited to the payout due for that project.

# 18. Governing law and contact

These terms are governed by the laws of India, and the courts of ${CONTACT.jurisdiction} have jurisdiction. Support: ${CONTACT.email} (${CONTACT.hours}).${WHATSAPP_SENTENCE} Grievances: ${CONTACT.grievanceEmail}.`;

const PRIVACY = `# In short

- Dolancer is operated by ${CONTACT.operator}. We collect only what we need to run your account, verify your identity, assign work and pay you in INR.
- Clients never see your name, contact details, level, location, payout or identity documents.
- Verification documents are encrypted at rest and deleted within 30 days of verification. Only an irreversible one-way PAN hash is kept to stop removed accounts from re-registering.
- Chat messages are automatically screened by AI and reviewed by a human supervisor when flagged.
- Under India's Digital Personal Data Protection Act 2023 (DPDP Act), you may access, correct, erase or raise grievances about your data at ${CONTACT.email} or ${CONTACT.grievanceEmail}.

The sections below are the full policy.

# 1. Who is responsible

Dolancer is operated by ${OPERATOR}, which acts as Data Fiduciary for personal data collected on Dolancer. Privacy contact: ${CONTACT.email}. Grievance officer: ${CONTACT.grievanceEmail}.

# 2. What we collect

- Account details: full name, email address, phone number (and WhatsApp number), date of birth (to enforce the 18+ age gate), timezone and country.
- Professional profile: selected work fields, sub-categories, years of experience, experience tier, portfolio links/files and availability.
- Verification documents: your PAN card number and image, plus a government-issued photo identity document (Aadhaar, passport, driving licence or voter ID).
- Payout details: your Indian bank account holder name, masked account details and IFSC code, or UPI ID, verified to match your profile name.
- Work records: offers received, accepted/declined actions, workspace assignments, stage notes, submissions, quality reviews and client/supervisor ratings.
- Communications: internal messages with supervisors/co-doers and support tickets.
- Technical & usage data: device/browser metadata, IP address, security events and privacy-safe product analytics events (never containing project briefs, file names or chat text).

# 3. How we use your data

- Creating, securing and managing your doer account and confirming you are 18 or older.
- Reviewing your identity verification and holding payouts until verified.
- Matching you with offers, overseeing delivery, calculating your level and running quality assurance.
- Disbursing payouts via RazorpayX, withholding Section 194J TDS and issuing quarterly TDS certificates and annual statements.
- Preventing fraud, duplicate referrals and re-registration of removed accounts.
- Operating support, audit logs and complying with Indian tax and accounting law.

We never sell your personal data and never use your verification documents for advertising.

# 4. What clients and supervisors see

Supervisors, QQD and Support operators see only what their role requires to assign work, moderate flagged messages, verify identity, handle tickets and disburse payouts.

Clients never see your name, email, phone, location, experience level, payout amount or verification documents. Clients see only your discipline label (for example, Design Expert) and the deliverables cleared by your supervisor.

Messages in project chat are automatically screened by an AI system for contact details and identity reveals. Flagged messages are held and reviewed by a human supervisor before any delivery decision is made.

# 5. Identity verification documents & PAN hash

Uploaded PAN and government photo ID files are encrypted at rest under random identifiers and cannot be read back through public URLs. Raw verification documents are permanently deleted within 30 days after your verification completes.

We retain an irreversible one-way cryptographic hash of your PAN indefinitely for one purpose only: preventing an account removed for serious misconduct from re-registering. Your PAN cannot be reconstructed from the hash. Full bank account numbers and VPAs are tokenised with our payouts provider (RazorpayX) and never stored in raw form.

# 6. Service providers & processors

We share data strictly under contract with providers needed to operate Dolancer: cloud infrastructure and encrypted object storage, RazorpayX for payouts, Resend for transactional emails, Cloudflare Turnstile for bot protection, Anthropic Claude for automated message screening, and separate-property privacy-safe product analytics (with zero PII and zero session recording on authenticated pages). Cross-border processing by providers uses legally required safeguards.

# 7. Browser storage & analytics

We keep authentication handling strict, minimise browser storage to UI state (such as drafts, read timestamps and collapsed sidebar state), and never store task briefs or chat messages in analytics. Session recording is never enabled inside authenticated Dolancer screens. Separate Dolancer analytics track non-PII funnel events (such as signup completion, verification submission, offers and payouts) solely to improve reliability and onboarding.

# 8. Retention periods

- Account details: life of account plus 30 days after deletion request.
- Verification documents: deleted within 30 days of verification.
- PAN one-way hash: indefinite (anti-misconduct re-registration control).
- Project work, deliverables & chat logs: 3 years from project completion for quality and dispute resolution.
- Payment, payout, invoice & TDS records: 8 years as required under Indian tax and accounting law.
- Security logs & IP/device data: 12 months; audit logs: indefinite; pseudonymised product analytics: 24 months.

# 9. Your rights under the DPDP Act 2023

You have the right to request access to your data, correction of inaccurate data, erasure (where not overridden by statutory 8-year tax retention or audit duties), withdrawal of consent and grievance redressal. Contact ${CONTACT.email}, or escalate unresolved matters to our grievance officer at ${CONTACT.grievanceEmail}.

# 10. Children

Dolancer is strictly for individuals aged 18 and over. Accounts discovered to belong to minors are closed and data removed.

# 11. Contact

Operator: ${OPERATOR}. Support: ${CONTACT.email}. Grievance officer: ${CONTACT.grievanceEmail}.`;

const ALLOWED_WORK = `# In short

- Dolancer is for honest professional work that the person paying for it is entitled to commission.
- We do not take academic work (coursework, essays, dissertations, exams or graded assignments).
- We do not take cybersecurity testing, system exploitation or unlawful work.
- If a brief looks wrong, stop and tell your supervisor before you do anything else.

The sections below are the full rules.

# 1. What Dolancer is for

Offers on Dolancer cover Writing & Content, Design, Creative & Media, IT & Software, AI Agents & Automations, Marketing, Research & Business and Something Else. Every project has a redacted brief, a deadline and a fixed INR payout, and a supervisor reviews the result before delivery.

# 2. Work we do not accept

Academic work and impersonation:

- Coursework, essays, dissertations, theses, exams, graded assignments or anything submitted for academic credit in another person's name.
- Sitting a test, interview or certification as someone else.

Cybersecurity and harmful work:

- Penetration testing, vulnerability scanning, accessing accounts/systems without verified authorisation, malware or tools designed to bypass security, licensing or access controls.
- Fraud, money laundering, harassment, hate, threats, discrimination or any sexual content involving a minor.

Dishonest or unlicensed work:

- Plagiarism, fabricated data/research/citations, fake reviews, followers or engagement, or forged documents.
- Legal, medical, financial or tax advice requiring a statutory licence unless explicitly authorised.

# 3. How the work must be done

- Do it yourself in the company-owned workspace. Do not subcontract or share project access.
- Deliver original work and disclose any permitted assets accurately. Never misstate AI tool usage where restricted.
- Keep all project conversations inside Dolancer. Never contact clients directly.

# 4. Reporting a brief

Stop immediately and message your supervisor or write to ${CONTACT.email}. Reporting an excluded brief in good faith never penalises you.`;

const PAYOUTS = `# In short

- Every offer states your exact fixed INR payout before tax (drawn from the 33% project doer pool) before you accept.
- Payouts release within 24 hours of client approval, or after 14 days if a client does not reply after delivery.
- Payouts go to your verified Indian bank account or UPI ID via RazorpayX.
- Section 194J TDS (10% once cumulative financial-year payments cross ₹50,000) is itemised separately alongside gross and net on every payout record.

The sections below are the full policy.

# 1. Fixed payout and transparency

You accept each project on a stated INR gross amount. You never negotiate with clients and never see client pricing. Traditional agency and marketplace deductions do not apply after acceptance.

# 2. Timing and release rules

- You mark work complete from the project workbench.
- Your supervisor completes quality checks and delivers to the client.
- Once the client approves, your payout is queued and executed within 24 hours.
- If a client stays silent for 14 days after delivery, your supervisor releases your payout anyway.

Note: Funds collected from clients sit in the company current account operated by ${CONTACT.operator} until release; this is a standard business current account and balances do not earn interest.

# 3. Payout accounts and security holds

Payouts run in INR via RazorpayX to your registered Indian bank account or UPI ID matching your profile and PAN name. Adding or replacing a payout method requires email OTP confirmation and is subject to a 24-hour security activation wait after your first method.

# 4. Section 194J TDS & statements

Under Section 194J of the Income Tax Act, 10% TDS applies once your cumulative payments in a financial year exceed ₹50,000 (computed on your cumulative financial-year total). PAN must be verified before any payout executes. Every payout row, annual FY statement and quarterly TDS certificate shows gross payout, TDS withheld and net payout separately.

# 5. Held or reduced payouts

We may hold or reduce a payout if identity/payout verification is incomplete, a security/fraud review is open, or a client refund results from substantially deficient work. Where a payout is held or reduced, you are told the reason and given an opportunity to respond.

# 6. Referral bonuses

Qualified doer referral bonuses (configured between ₹100 and ₹200) credit to your available balance after the referred doer's first project is approved, pay out with your next payout, and count toward cumulative financial-year TDS.`;

const GRIEVANCE = `# In short

- Start with support inside your account or at ${CONTACT.email} (${CONTACT.hours}).
- Escalate unresolved concerns or personal data requests to our grievance officer at ${CONTACT.grievanceEmail}.
- We acknowledge grievances within 24 hours and aim to resolve them within 15 days.

The sections below are the full process.

# 1. Step one: support

Raise a ticket inside Dolancer or write to ${CONTACT.email} with your account email, project reference (if any) and what happened.${CONTACT.whatsapp ? ` WhatsApp urgent contact: ${CONTACT.whatsapp}.` : ""}

# 2. Step two: grievance officer

If support has not resolved the issue, email ${CONTACT.grievanceEmail} with your account email, project/payout details, prior ticket reference and requested outcome. Never send raw identity document images by email.

# 3. Review & protection

An independent reviewer outside the original decision assesses the complaint, acknowledges within 24 hours and targets a written resolution within 15 days. Raising a grievance in good faith never penalises your level, ratings or offers. Unresolved legal disputes fall under the governing law of India and courts of ${CONTACT.jurisdiction}.`;

export const LOCAL_DOCUMENTS: Record<LegalKind, LegalDocument> = {
  terms: { kind: "terms", version: VERSION, title: "Terms and Conditions", effectiveAt: EFFECTIVE_AT, content: TERMS },
  privacy: { kind: "privacy", version: PRIVACY_VERSION, title: "Privacy Policy", effectiveAt: PRIVACY_EFFECTIVE_AT, content: PRIVACY },
  "allowed-work": { kind: "allowed-work", version: VERSION, title: "Allowed Work", effectiveAt: EFFECTIVE_AT, content: ALLOWED_WORK },
  payouts: { kind: "payouts", version: VERSION, title: "Payouts and Tax", effectiveAt: EFFECTIVE_AT, content: PAYOUTS },
  grievance: { kind: "grievance", version: VERSION, title: "Grievances", effectiveAt: EFFECTIVE_AT, content: GRIEVANCE },
};
