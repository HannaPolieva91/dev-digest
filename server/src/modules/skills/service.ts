import type { Container } from '../../platform/container.js';
import type {
  Skill,
  SkillImportPreview,
  SkillPromptBlock,
  SkillSource,
  SkillStatsSummary,
  SkillType,
  SkillVersion,
} from '@devdigest/shared';
import { formatSkill } from '@devdigest/reviewer-core';
import { AppError, NotFoundError } from '../../platform/errors.js';
import { SkillsRepository } from './repository.js';
import {
  isBodyChange,
  isSkillNameConflict,
  isUntrustedSource,
  normalizeVersionNote,
  restoreNote,
  toSkillDto,
  toSkillVersionDto,
  toStatsSummaries,
} from './helpers.js';
import { previewSkillImport } from './import.js';

/**
 * Skills service — the DB is the source of truth for a workspace's skills.
 * A skill is prompt text only (name + directive description + markdown body):
 * no tools, no scripts, no code paths. Agents reference skills by link
 * (agents module), so one skill is reused across many agents.
 */

export interface CreateSkillInput {
  name: string;
  description: string;
  type: SkillType;
  body: string;
  source?: SkillSource;
  enabled?: boolean;
  /** Repo paths the rules were extracted from. */
  evidence_files?: string[];
}

export interface UpdateSkillInput {
  name?: string;
  description?: string;
  type?: SkillType;
  body?: string;
  enabled?: boolean;
  /** "What changed" — kept only when the body changes. */
  version_note?: string;
}

export class SkillsService {
  private repo: SkillsRepository;

  constructor(private container: Container) {
    this.repo = new SkillsRepository(container.db);
  }

  async list(workspaceId: string): Promise<Skill[]> {
    return (await this.repo.list(workspaceId)).map(toSkillDto);
  }

  async get(workspaceId: string, id: string): Promise<Skill | undefined> {
    const row = await this.repo.getById(workspaceId, id);
    return row ? toSkillDto(row) : undefined;
  }

  async create(workspaceId: string, input: CreateSkillInput): Promise<Skill> {
    const name = input.name.trim();
    await this.assertNameFree(workspaceId, name);
    const source = input.source ?? 'manual';
    const row = await this.withNameConflict(name, () => this.repo.insert({
      workspaceId,
      name,
      description: input.description.trim(),
      type: input.type,
      source,
      body: input.body,
      evidenceFiles: input.evidence_files ?? null,
      // Imported skills are someone else's instructions: saved disabled until vetted.
      enabled: isUntrustedSource(source) ? false : (input.enabled ?? true),
    }));
    return toSkillDto(row);
  }

  async update(workspaceId: string, id: string, patch: UpdateSkillInput): Promise<Skill | undefined> {
    const { version_note, ...fields } = patch;
    if (fields.name !== undefined) await this.assertNameFree(workspaceId, fields.name.trim(), id);
    const row = await this.withNameConflict(fields.name?.trim() ?? '', () => this.repo.update(workspaceId, id, {
      ...fields,
      ...(fields.name !== undefined ? { name: fields.name.trim() } : {}),
      ...(fields.description !== undefined ? { description: fields.description.trim() } : {}),
      versionNote: normalizeVersionNote(version_note),
    }));
    return row ? toSkillDto(row) : undefined;
  }

  async delete(workspaceId: string, id: string): Promise<boolean> {
    return this.repo.deleteById(workspaceId, id);
  }

  async listVersions(workspaceId: string, id: string): Promise<SkillVersion[] | undefined> {
    if (!(await this.repo.getById(workspaceId, id))) return undefined;
    return (await this.repo.listVersions(workspaceId, id)).map(toSkillVersionDto);
  }

  /**
   * Restore = save an old body as a NEW version ("Restored from vN"); history
   * is never rewritten. undefined → skill not in this workspace (route → 404).
   */
  async restoreVersion(workspaceId: string, id: string, version: number): Promise<Skill | undefined> {
    const skill = await this.repo.getById(workspaceId, id);
    if (!skill) return undefined;
    const snapshot = await this.repo.getVersion(workspaceId, id, version);
    if (!snapshot) throw new NotFoundError(`Version v${version} not found`);
    if (!isBodyChange(skill, snapshot.body)) {
      throw new AppError('already_current', `v${version} has the same body as the current version.`, 409);
    }
    const row = await this.repo.update(workspaceId, id, { body: snapshot.body, versionNote: restoreNote(version) });
    return row ? toSkillDto(row) : undefined;
  }

  /** The exact block a reviewer receives (same formatSkill + tokenizer as a review run). */
  async promptBlock(workspaceId: string, id: string): Promise<SkillPromptBlock | undefined> {
    const skill = await this.repo.getById(workspaceId, id);
    if (!skill) return undefined;
    const block = formatSkill({ name: skill.name, description: skill.description, body: skill.body });
    return { block, tokens: this.container.tokenizer.count(block) };
  }

  /** Numbers for every card in the list, in one round trip. */
  async statsSummaries(workspaceId: string): Promise<SkillStatsSummary[]> {
    const [skills, agents] = await Promise.all([
      this.repo.list(workspaceId),
      this.repo.countLinkedAgents(workspaceId),
    ]);
    return toStatsSummaries(skills.map((sk) => sk.id), agents);
  }

  /** Parse an upload into a preview. Saves nothing — confirmation is a separate POST /skills. */
  preview(filename: string, contentBase64: string): SkillImportPreview {
    return previewSkillImport(filename, Buffer.from(contentBase64, 'base64'));
  }

  /** Names identify skills in the UI, exports and prompt blocks — keep them unique per workspace. */
  private async assertNameFree(workspaceId: string, name: string, selfId?: string): Promise<void> {
    const clash = await this.repo.getByName(workspaceId, name);
    if (clash && clash.id !== selfId) throw this.nameTaken(name);
  }

  /** The check above can lose a race; the unique index decides, and that is a 409 too. */
  private async withNameConflict<T>(name: string, write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (err) {
      if (isSkillNameConflict(err)) throw this.nameTaken(name);
      throw err;
    }
  }

  private nameTaken(name: string): AppError {
    return new AppError('conflict', `A skill named "${name}" already exists.`, 409);
  }
}
