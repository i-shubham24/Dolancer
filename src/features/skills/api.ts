import { api } from "@/lib/api-client";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";
import { SKILL_AREAS, areaSlug, skillSlug } from "./catalog";
import { skillsFromMe } from "@/api/adapters";
import { fetchMe } from "@/api/me";
import { withRouteFallback } from "@/lib/backend-capabilities";

export interface SkillOption {
  /** Sub-category slug (SUB-001), e.g. `blog-writing`. */
  id: string;
  name: string;
  /** Area display name, e.g. "Writing & Content". */
  category: string;
  /** Area slug (SUB-001), e.g. `writing-content`. */
  categorySlug: string;
  selected: boolean;
}

/** `GET /api/v1/config/categories` (SUB-001): `{ version, categories: [{ slug, name, subCategories: [{ slug, name }] }] }`. */
export interface ConfigCategoriesDto {
  version?: number;
  categories?: Array<{
    slug?: string;
    name?: string;
    subCategories?: Array<{ slug?: string; name?: string }>;
  }>;
}

/** The DO-001 profile fields this file reads and writes: slugs only. */
interface DoerProfileSkillsDto {
  fields?: string[];
  subCategories?: string[];
}

async function pickDemoSkill(skillId: string, selected: boolean): Promise<void> {
  const { demo, demoRespond } = await loadDemoData();
  return demoRespond(() => {
    const skill = demo.skills.find((entry) => entry.id === skillId);
    if (skill) skill.selected = selected;
  });
}

/**
 * Builds the skill list from SUB-001 categories and the DO-001 profile. A
 * sub-category is selected only when its own slug is in `subCategories`; picking a
 * field never selects every sub-category in it. Malformed rows are skipped, not fatal.
 */
export function mapSkillOptions(config: ConfigCategoriesDto | null | undefined, profile: DoerProfileSkillsDto | null | undefined): SkillOption[] {
  const selectedSubs = new Set(profile?.subCategories ?? []);
  const options: SkillOption[] = [];
  for (const cat of config?.categories ?? []) {
    if (!cat?.slug || !cat.name) continue;
    for (const sub of cat.subCategories ?? []) {
      if (!sub?.slug || !sub.name) continue;
      options.push({
        id: sub.slug,
        name: sub.name,
        category: cat.name,
        categorySlug: cat.slug,
        selected: selectedSubs.has(sub.slug),
      });
    }
  }
  return options.sort((a, b) => a.name.localeCompare(b.name));
}

/** DO-001 PATCH body: `fields` and `subCategories` as slugs, fields derived from the picked sub-categories. */
export function skillsPatchBody(selected: SkillOption[]): { fields: string[]; subCategories: string[] } {
  return {
    fields: [...new Set(selected.map((skill) => skill.categorySlug))],
    subCategories: [...new Set(selected.map((skill) => skill.id))],
  };
}

export async function fetchSkills(): Promise<SkillOption[]> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() =>
      demo.skills
        .map((skill) => ({ ...skill, categorySlug: areaSlug(skill.category) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    );
  }

  const [config, profile] = await Promise.all([
    withRouteFallback(
      "config-categories",
      () => api.get<ConfigCategoriesDto>("/config/categories"),
      localCategories,
    ),
    withRouteFallback(
      "doer-profile",
      () => api.get<DoerProfileSkillsDto>("/doer/profile"),
      async (): Promise<DoerProfileSkillsDto> => skillsFromMe(await fetchMe()),
    ),
  ]);
  return mapSkillOptions(config, profile);
}

/**
 * The app's own list in the config-categories shape, with the same slugs, used while the
 * backend has no categories route. Signup stores these slugs, so they match on read.
 */
export function localCategories(): ConfigCategoriesDto {
  return {
    categories: SKILL_AREAS.map((area) => ({
      slug: areaSlug(area.name),
      name: area.name,
      subCategories: area.skills.map((name) => ({ slug: skillSlug(name), name })),
    })),
  };
}

async function persistSkillSelection(skillId: string, add: boolean): Promise<void> {
  const all = await fetchSkills();
  const nextSelected = all.filter((skill) => (skill.id === skillId ? add : skill.selected));
  await api.patch("/doer/profile", skillsPatchBody(nextSelected));
}

export async function addSkill(skillId: string): Promise<void> {
  if (isDemo()) return pickDemoSkill(skillId, true);
  await persistSkillSelection(skillId, true);
}

export async function removeSkill(skillId: string): Promise<void> {
  if (isDemo()) return pickDemoSkill(skillId, false);
  await persistSkillSelection(skillId, false);
}
