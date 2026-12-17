import { BarChart3, Bot, Clapperboard, Code2, Megaphone, MoreHorizontal, Palette, PenLine, type LucideIcon } from "lucide-react";

/**
 * The skill list, in the same broad areas the public site lists, grouped the way job
 * sites do it.
 *
 * Area names match project categories, because that is what offers are matched on:
 * picking any skill in an area brings that area's work to the doer. The demo seeds
 * its catalogue from this list; with a live backend the server's catalogue comes
 * first and this list fills in search suggestions.
 */
export interface SkillArea {
  name: string;
  icon: LucideIcon;
  /** Tile colours for the area's icon. */
  tone: string;
  skills: string[];
}

export const SKILL_AREAS: SkillArea[] = [
  {
    name: "Writing & Content",
    icon: PenLine,
    tone: "bg-highlight-light text-highlight",
    skills: [
      "Blog writing",
      "Content writing",
      "SEO writing",
      "Copywriting",
      "Article writing",
      "Website content",
      "Technical writing",
      "Creative writing",
      "Ghostwriting",
      "Proofreading",
      "Editing",
      "Case studies",
      "Whitepapers",
      "Ebook writing",
      "Scriptwriting",
      "Product descriptions",
      "Email writing",
      "Newsletter writing",
      "Press releases",
      "Resume writing",
      "Grant writing",
      "UX writing",
      "Speech writing",
      "Ad copy",
      "Landing pages",
      "Hindi writing",
      "Translation, English and Hindi",
      "Transcription",
    ],
  },
  {
    name: "Marketing",
    icon: Megaphone,
    tone: "bg-secondary-light text-secondary-hover",
    skills: [
      "Social media copy",
      "Social media marketing",
      "Digital marketing",
      "Content calendars",
      "Instagram marketing",
      "LinkedIn marketing",
      "Facebook ads",
      "Google Ads",
      "SEO",
      "On-page SEO",
      "Off-page SEO",
      "Keyword research",
      "Email marketing",
      "Email campaigns",
      "WhatsApp marketing",
      "Influencer outreach",
      "Affiliate marketing",
      "Marketing strategy",
      "Brand strategy",
      "Community management",
      "Performance marketing",
      "Growth marketing",
      "Public relations",
      "Event promotion",
      "YouTube channel growth",
    ],
  },
  {
    name: "Design",
    icon: Palette,
    tone: "bg-danger-bg text-danger-ink",
    skills: [
      "Graphic design",
      "Logo design",
      "Social graphics",
      "Presentation design",
      "Canva",
      "Adobe Photoshop",
      "Adobe Illustrator",
      "Figma",
      "UI design",
      "UX design",
      "Web design",
      "Mobile app design",
      "Wireframing",
      "Brand identity",
      "Infographics",
      "Illustration",
      "Packaging design",
      "Print design",
      "Poster design",
      "Brochure design",
      "Icon design",
      "Banner design",
      "Thumbnail design",
      "Photo editing",
    ],
  },
  {
    name: "Research & Business",
    icon: BarChart3,
    tone: "bg-warning-bg text-warning-ink",
    skills: [
      "Market research",
      "Survey analysis",
      "Competitor research",
      "Product research",
      "Business plans",
      "Pitch decks",
      "Financial modelling",
      "Business analysis",
      "Report writing",
      "Data entry",
      "Virtual assistance",
      "Lead generation",
      "Sales outreach",
      "Cold emailing",
      "CRM management",
      "Customer support",
      "Project management",
      "Bookkeeping",
      "Accounting",
      "Tally",
      "GST filing",
      "HR and recruitment",
      "Legal research",
      "Operations support",
      "Microsoft Excel",
      "Google Sheets",
      "Data analysis",
      "Data visualisation",
      "Power BI",
      "Tableau",
    ],
  },
  {
    name: "Creative & Media",
    icon: Clapperboard,
    tone: "bg-success-bg text-success-ink",
    skills: [
      "Video editing",
      "Reels editing",
      "YouTube video editing",
      "Short-form video",
      "Adobe Premiere Pro",
      "Final Cut Pro",
      "DaVinci Resolve",
      "CapCut",
      "After Effects",
      "Motion graphics",
      "2D animation",
      "Explainer videos",
      "Product videos",
      "Colour grading",
      "Video scripting",
      "Captions and subtitles",
      "Voice-over",
      "Podcast editing",
      "Audio editing",
      "Sound design",
      "Photo retouching",
      "Product photo editing",
      "Social media assets",
    ],
  },
  {
    name: "IT & Software",
    icon: Code2,
    tone: "bg-info-bg text-info-ink",
    skills: [
      "Web development",
      "Front-end development",
      "Back-end development",
      "React",
      "JavaScript",
      "TypeScript",
      "HTML and CSS",
      "Node.js",
      "Python",
      "PHP",
      "WordPress",
      "Shopify",
      "App development",
      "Flutter",
      "REST APIs",
      "Database design",
      "SQL",
      "Scripting",
      "Software testing",
      "Bug fixing",
      "Website maintenance",
      "Cloud setup",
      "Git and GitHub",
    ],
  },
  {
    name: "AI Agents & Automations",
    icon: Bot,
    tone: "bg-violet-light text-violet",
    skills: [
      "Workflow automation",
      "Zapier",
      "Make",
      "n8n",
      "Chatbot building",
      "AI agents",
      "Prompt writing",
      "AI pipelines",
      "Data processing",
      "Web scraping",
      "Google Apps Script",
      "Excel automation",
      "CRM automation",
      "Email automation",
      "API integrations",
      "No-code tools",
      "Airtable",
      "Notion setup",
    ],
  },
  {
    name: "Something Else",
    icon: MoreHorizontal,
    tone: "bg-panel text-ink-2",
    skills: [
      "Research briefs",
      "Market & desk research",
      "Operations documentation",
      "Custom specialist work",
    ],
  },
];

const FALLBACK: Omit<SkillArea, "name" | "skills"> = { icon: PenLine, tone: "bg-panel text-ink-2" };

/** The look for an area, including ones the server has that this list does not. */
export function areaLook(name: string): Omit<SkillArea, "name" | "skills"> {
  return SKILL_AREAS.find((area) => area.name === name) ?? FALLBACK;
}

/** A stable id for a listed skill, the same on every load. */
export function skillId(name: string): string {
  return `skill-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")}`;
}

/**
 * Category slugs as SUB-001 plans them (`GET /config/categories`), used for the doer
 * profile `fields` (DO-001). Until SUB-001 ships, this list is the local fallback.
 */
export const AREA_SLUGS: Record<string, string> = {
  "Writing & Content": "writing-content",
  Marketing: "marketing",
  Design: "design",
  "Research & Business": "research-business",
  "Creative & Media": "creative-media",
  "IT & Software": "it-software",
  "AI Agents & Automations": "ai-automation",
  "Something Else": "something-else",
};

/** The config slug for an area name; unknown names are slugged the same way. */
export function areaSlug(name: string): string {
  return AREA_SLUGS[name] ?? skillSlug(name);
}

/** A sub-category slug from its name, the same shape SUB-001 uses (`blog-article`). */
export function skillSlug(name: string): string {
  return name.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}
