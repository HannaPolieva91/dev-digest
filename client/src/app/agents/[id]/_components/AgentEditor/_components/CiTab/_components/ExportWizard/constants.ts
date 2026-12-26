import type { CiExportInputBody } from "@devdigest/shared";

export type Trigger = NonNullable<CiExportInputBody["triggers"]>[number];
export type PostAs = NonNullable<CiExportInputBody["post_as"]>;
export type InstallChoice = NonNullable<CiExportInputBody["action"]>;

export const STEP_KEYS = ["target", "preview", "configure", "install"] as const;
export const TARGET_STEP = 0;
export const PREVIEW_STEP = 1;
export const CONFIGURE_STEP = 2;
export const INSTALL_STEP = 3;

export const TRIGGERS: readonly Trigger[] = ["opened", "synchronize", "reopened"];
export const DEFAULT_TRIGGERS: readonly Trigger[] = ["opened", "synchronize"];
export const POST_AS_VALUES: readonly PostAs[] = ["github_review", "pr_comment", "none"];

export const RUNNER_PREFIX = ".devdigest/runner/";
export const ZIP_NAME = "devdigest-ci.zip";
/** Contract limit of `CiExportInput.workflow`. */
export const MAX_WORKFLOW_LENGTH = 65_536;
