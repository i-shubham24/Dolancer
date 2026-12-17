/**
 * Public site content.
 *
 * The visual system is expressive, but the product language stays precise. Public
 * copy describes a managed, supervisor-routed service rather than an open market.
 */

export interface Category {
  name: string;
  blurb: string;
}

export const CATEGORIES: Category[] = [
  { name: "Writing & Content", blurb: "Articles, editing, technical writing, product content and copy." },
  { name: "Design", blurb: "Brand identity, UI and UX, presentations, illustration and print." },
  { name: "Creative & Media", blurb: "Video, motion, audio, photo retouching and social assets." },
  { name: "IT & Software", blurb: "Web development, apps, scripts, APIs, QA and integrations." },
  { name: "AI Agents & Automations", blurb: "Workflow automation, integrations, data processing and AI pipelines." },
  { name: "Marketing", blurb: "SEO, paid media, social, email and content strategy." },
  { name: "Research & Business", blurb: "Market research, competitor analysis, business plans and data work." },
  { name: "Something Else", blurb: "Other kinds of work come up too. Your supervisor will tell you where it fits." },
];

export interface Step {
  title: string;
  body: string;
}

export const STEPS: Step[] = [
  {
    title: "Create your account",
    body: "Use passwordless email access, confirm that you are 18 or older, add your skills and one work sample, and accept our terms.",
  },
  {
    title: "Complete verification",
    body: "Upload your PAN card, a government-issued photo ID, and your bank or UPI details. You can explore your dashboard right away, and verification clears you for offers.",
  },
  {
    title: "Receive an assigned offer",
    body: "A supervisor sends you a specific project with its redacted brief, deadline, workspace and fixed INR payout from the 33% doer pool. No bidding or proposals.",
  },
  {
    title: "Deliver through review",
    body: "Work in the company workspace, speak with your supervisor, submit for quality review, and receive payout within 24 hours of approval.",
  },
];

export interface Difference {
  title: string;
  body: string;
}

export const DIFFERENCES: Difference[] = [
  {
    title: "No bidding",
    body: "You never lower your price to win work. A supervisor sends you a project when it fits your skills.",
  },
  {
    title: "Pay is fixed first",
    body: "Every offer shows what you will earn before you accept. No surprise cuts. No bargaining halfway.",
  },
  {
    title: "A supervisor has your back",
    body: "A supervisor checks your work before it goes out and talks to the client for you. You never have to chase the client.",
  },
  {
    title: "You choose what to accept",
    body: "You can say yes or no to any offer. When you say yes, you agree to the work and the deadline shown. There is a limit on how many projects you can hold at once.",
  },
  {
    title: "No invoices to chase",
    body: "You do not bill anyone. When the project is approved, your pay is sent to the account you registered.",
  },
  {
    title: "Levels open better briefs",
    body: "Completing projects with strong ratings moves you up the levels, unlocking earlier priority on complex offers.",
  },
];

export interface Faq {
  question: string;
  answer: string;
}

export const FAQS: Faq[] = [
  {
    question: "When do I get paid?",
    answer:
      "Within 24 hours of client approval after your supervisor clears the work. If the client does not reply within 14 days after delivery, your supervisor releases the payout anyway. Your earnings page lists gross, TDS, and net on every payout.",
  },
  {
    question: "How much does a project pay?",
    answer:
      "Each offer shows your fixed INR pay before tax from the 33% project doer pool before you accept. There is no category rate list, because pay depends on the work, complexity and deadline.",
  },
  {
    question: "How does the money reach me?",
    answer:
      "In INR via RazorpayX by UPI or bank transfer to the verified account you registered. Every payout record shows gross amount, Section 194J TDS (10% over ₹50,000 in a financial year), net payout and bank reference.",
  },
  {
    question: "How do projects reach me?",
    answer:
      "A supervisor picks verified doers whose skills fit the project and sends them an offer (or posts eligible fallback listings). There is no client browsing, no bidding and no searching for clients.",
  },
  {
    question: "Can I work on several projects at once?",
    answer:
      "Yes, up to 3 active projects at once, so quality stays high. When your 3 slots are full, your status flips to Busy until one finishes.",
  },
  {
    question: "Do I talk to the client?",
    answer:
      "No. You talk to your supervisor. The client only sees your discipline label, never your name, location, or payout.",
  },
  {
    question: "What do you need to verify me?",
    answer:
      "Your PAN card, a government-issued photo identity document (such as Aadhaar, passport, driving licence or voter ID), and your Indian bank account or UPI details. Uploaded ID documents are deleted within 30 days of verification, and only a one-way PAN hash is kept as explained in the Privacy Policy.",
  },
  {
    question: "What work is not allowed?",
    answer:
      "We do not take coursework, essays, dissertations, exams or graded assignments. We also do not take cybersecurity testing, impersonation, copied work, fabricated data or anything illegal. Ask support if a brief looks wrong.",
  },
  {
    question: "What happens if my work needs changes?",
    answer:
      "Your supervisor tells you what to change, and you revise it inside the agreed brief. Anything beyond the original brief must be agreed with your supervisor in writing first.",
  },
];

/** Existing proof sections are intentionally left unchanged until the evidence review. */
export interface Testimonial {
  quote: string;
  name: string;
  discipline: string;
}

export const TESTIMONIALS: Testimonial[] = [];

const metaEnv = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

export const CONTACT = {
  brand: "Dolancer",
  operator: "Assign Experts Private Limited",
  email: "support@dolancer.com",
  grievanceEmail: "grievance@assignexperts.in",
  whatsapp: (metaEnv.VITE_WHATSAPP_NUMBER ?? "").trim(),
  hours: "24 hours a day, 7 days a week",
  company: "Assign Experts Private Limited",
  address: (metaEnv.VITE_COMPANY_ADDRESS ?? "").trim(),
  cin: (metaEnv.VITE_COMPANY_CIN ?? "").trim(),
  /** PRD §23: "the courts of [city], Punjab". The city comes from config; without it, Punjab alone. */
  jurisdiction: (metaEnv.VITE_JURISDICTION_CITY ?? "").trim()
    ? `${(metaEnv.VITE_JURISDICTION_CITY ?? "").trim()}, Punjab, India`
    : "Punjab, India",
} as const;

/**
 * "Assign Experts Private Limited, <address> (CIN: <cin>)", leaving out any part that
 * is not configured, so legal text never shows an empty "(CIN: )".
 */
export function operatorLine(contact: { operator: string; address: string; cin: string } = CONTACT): string {
  const withAddress = contact.address ? `${contact.operator}, ${contact.address}` : contact.operator;
  return contact.cin ? `${withAddress} (CIN: ${contact.cin})` : withAddress;
}
