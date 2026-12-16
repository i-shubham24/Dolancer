import { api } from "@/lib/api-client";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";

export interface SkillOption {
  id: string;
  name: string;
  category: string;
  selected: boolean;
}

interface ConfigCategoryDto {
  id: string;
  slug?: string;
  name: string;
  category?: string;
  subCategories?: Array<{ id?: string; slug?: string; name: string } | string>;
}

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
 * Fetch available categories/disciplines (`GET /api/v1/config/categories`) combined with
 * the doer's active selections on `/api/v1/doer/profile`.
 */
export async function fetchSkills(): Promise<SkillOption[]> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => [...demo.skills].sort((a, b) => a.name.localeCompare(b.name)));
  }

  const [catalogueRes, profile] = await Promise.all([
    api.get<{ items?: ConfigCategoryDto[]; categories?: ConfigCategoryDto[] } | ConfigCategoryDto[]>("/config/categories"),
    api.get<DoerProfileSkillsDto>("/doer/profile"),
  ]);

  const rawCategories = Array.isArray(catalogueRes)
    ? catalogueRes
    : (catalogueRes?.items ?? catalogueRes?.categories ?? []);

  const selectedFields = new Set(profile?.fields ?? []);
  const selectedSubs = new Set(profile?.subCategories ?? []);

  const options: SkillOption[] = [];
  for (const cat of rawCategories) {
    const catKey = cat.slug ?? cat.id;
    const subs = cat.subCategories ?? [];
    if (subs.length > 0) {
      for (const sub of subs) {
        const subName = typeof sub === "string" ? sub : sub.name;
        const subSlug = typeof sub === "string" ? sub : (sub.slug ?? sub.id ?? sub.name);
        const subId = typeof sub === "string" ? `${catKey}:${sub}` : (sub.id ?? `${catKey}:${subSlug}`);
        options.push({
          id: subId,
          name: subName,
          category: cat.category ?? cat.name,
          selected:
            selectedSubs.has(subId) ||
            selectedSubs.has(subSlug) ||
            selectedSubs.has(subName) ||
            selectedFields.has(catKey) ||
            selectedFields.has(cat.name),
        });
      }
    } else {
      options.push({
        id: catKey,
        name: cat.name,
        category: cat.category ?? cat.name,
        selected: selectedFields.has(catKey) || selectedFields.has(cat.id) || selectedFields.has(cat.name),
      });
    }
  }

  return options.sort((a, b) => a.name.localeCompare(b.name));
}

async function persistSkillSelection(skillId: string, add: boolean): Promise<void> {
  const all = await fetchSkills();
  const nextSelected = all.filter((skill) => (skill.id === skillId ? add : skill.selected));
  const fields = [...new Set(nextSelected.map((skill) => skill.category))];
  const subCategories = [...new Set(nextSelected.map((skill) => skill.name))];

  await api.patch("/doer/profile", { fields, subCategories });
}

export async function addSkill(skillId: string): Promise<void> {
  if (isDemo()) return pickDemoSkill(skillId, true);
  await persistSkillSelection(skillId, true);
}

export async function removeSkill(skillId: string): Promise<void> {
  if (isDemo()) return pickDemoSkill(skillId, false);
  await persistSkillSelection(skillId, false);
}
