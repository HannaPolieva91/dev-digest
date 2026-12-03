import type { SmartDiffRole } from "@devdigest/shared";

/** Role → `prReview.smartDiff` message key of its label. Record: a new role fails typecheck. */
export const ROLE_LABEL_KEY: Record<
  SmartDiffRole,
  "coreLabel" | "testsLabel" | "wiringLabel" | "docsLabel" | "boilerplateLabel"
> = {
  core: "coreLabel",
  tests: "testsLabel",
  wiring: "wiringLabel",
  docs: "docsLabel",
  boilerplate: "boilerplateLabel",
};

/** Groups that start collapsed. */
export const COLLAPSED_ROLES: ReadonlySet<SmartDiffRole> = new Set<SmartDiffRole>(["docs", "boilerplate"]);
