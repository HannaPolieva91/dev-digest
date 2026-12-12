import type { IconName } from "@devdigest/ui";
import { SKILL_TABS, type SkillTab } from "../../../constants";

/** Tab descriptors; `labelKey` resolves under the `skills` namespace. */
export const TABS: readonly { key: SkillTab; labelKey: string; icon: IconName }[] = SKILL_TABS.map((key) => ({
  key,
  labelKey: `detail.tabs.${key}`,
  icon: ({ config: "Settings", preview: "Eye", versions: "History", context: "FileText" } as const)[key],
}));
