import { stringify } from 'yaml';
import { formatSkill, type SkillPart } from '@devdigest/reviewer-core';
import type { AgentManifest, CiFile } from '@devdigest/shared';
import { AppError, ExternalServiceError } from '../../platform/errors.js';
import {
  AGENTS_DIR,
  GITHUB_ACCESS,
  MAX_SLUG_CHARS,
  MEMORY_PATH,
  RUNNER_DIR,
  SKILLS_DIR,
  WORKFLOW_PATH,
} from './constants.js';

/** Pure rules of the export: file names, file contents, error wording. */

export function slugify(name: string, fallback: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, MAX_SLUG_CHARS)
    .replace(/-$/, '');
  return slug || fallback;
}

/** `base`, or `base-2`, `base-3`… when the name is already taken; records the result. */
function claim(base: string, taken: Set<string>): string {
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  taken.add(slug);
  return slug;
}

export interface ExportAgent {
  id: string;
  name: string;
  provider: AgentManifest['provider'];
  model: string;
  systemPrompt: string;
  strategy: AgentManifest['strategy'];
  ciFailOn: AgentManifest['ci_fail_on'];
  version: number;
}

export interface ExportSources {
  agent: ExportAgent;
  skills: (SkillPart & { id: string })[];
  runner: { files: { name: string; contents: string }[]; version: string };
  workflow: string;
}

export function manifestFileName(agent: { id: string; name: string }): string {
  return `${slugify(agent.name, `agent-${agent.id.slice(0, 8)}`)}.yaml`;
}

export function buildFiles({ agent, skills, runner, workflow }: ExportSources): CiFile[] {
  const taken = new Set<string>();
  const named = skills.map((skill) => ({
    skill,
    slug: claim(slugify(skill.name, `skill-${skill.id.slice(0, 8)}`), taken),
  }));
  const manifest: AgentManifest = {
    name: agent.name,
    provider: agent.provider,
    model: agent.model,
    system_prompt: agent.systemPrompt,
    skills: named.map((n) => n.slug),
    strategy: agent.strategy,
    ci_fail_on: agent.ciFailOn,
    version: agent.version,
    runner_version: runner.version,
  };
  const fixed = (path: string, contents: string): CiFile => ({ path, contents, editable: false });

  return [
    fixed(`${AGENTS_DIR}/${manifestFileName(agent)}`, stringify(manifest, { lineWidth: 0 })),
    ...named.map(({ skill, slug }) =>
      fixed(
        `${SKILLS_DIR}/${slug}.md`,
        formatSkill({ name: skill.name, description: skill.description, body: skill.body }),
      ),
    ),
    fixed(MEMORY_PATH, ''),
    ...runner.files.map((f) => fixed(`${RUNNER_DIR}/${f.name}`, f.contents)),
    { path: WORKFLOW_PATH, contents: workflow, editable: true },
  ];
}

/** Turns a failed GitHub call (or a missing token) into the message the user sees. */
export function toGitHubError(err: unknown, repo: string, branch: string): AppError {
  const missingToken = err instanceof AppError && err.code === 'config_error';
  if (err instanceof AppError && !missingToken) return err;
  const status = (err as { status?: number })?.status;
  if (missingToken || status === 401 || status === 403 || status === 404) {
    return new ExternalServiceError(
      `GitHub refused access to ${repo} (branch "${branch}"). The GitHub token needs ${GITHUB_ACCESS}. ` +
        'You can copy the files as a zip instead.',
    );
  }
  return new ExternalServiceError(`GitHub request for ${repo} failed: ${(err as Error).message}`);
}
