import { formatSpecsBlock } from '@devdigest/reviewer-core';
import {
  MAX_CONTEXT_DOC_BYTES,
  type AgentContext,
  type ContextAttachment,
  type ContextDoc,
  type ContextDocStatus,
  type ContextIndex,
  type SkillContext,
  type SpecSkipped,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, NotFoundError, ValidationError } from '../../platform/errors.js';
import {
  CONTEXT_SCAN_EXCLUDED_DIRS,
  MAX_CONTEXT_SCAN_FILES,
  PROJECT_CONTEXT_TOKEN_BUDGET,
  TOKEN_CACHE_MAX_ENTRIES,
} from './constants.js';
import {
  attachmentErrors,
  docKind,
  effectiveDocs,
  isContextDocPath,
  projectContextLogLine,
  selectWithinBudget,
  usedByAgentCounts,
  type OrderedPath,
  type SkillDocs,
} from './helpers.js';
import { ProjectContextRepository, type SkillDocRow } from './repository.js';

export interface ResolvedProjectContext {
  /** Structurally a reviewer-core SpecPart. */
  specs: { path: string; content: string }[];
  /** = trace.specs_read, in prompt order. */
  read: string[];
  /** = trace.specs_skipped. */
  skipped: SpecSkipped[];
  logLine: string;
}

interface ScanFile {
  size: number;
  mtimeMs: number;
}
interface Scan {
  state: 'ok' | 'not_cloned';
  cloneRoot: string | null;
  files: Map<string, ScanFile>;
  truncated: boolean;
}
interface DocInfo {
  status: ContextDocStatus;
  tokens: number | null;
  kind: ContextDoc['kind'] | null;
}

const READ_CONCURRENCY = 16;

export class ProjectContextService {
  private repo: ProjectContextRepository;
  /** key `${repoId}\0${path}\0${size}\0${mtimeMs}` → tokens; FIFO eviction. */
  private tokenCache = new Map<string, number>();

  constructor(private container: Container) {
    this.repo = new ProjectContextRepository(container.db);
  }

  // ------------------------------------------------------------- repo index

  async getIndex(workspaceId: string, repoId: string): Promise<ContextIndex> {
    const scan = await this.scanRepo(workspaceId, repoId);
    const usage = await this.usageCounts(workspaceId, repoId);
    const entries = [...scan.files.entries()];
    const tokens = await this.mapLimited(entries, ([path, f]) => this.tokensForFile(scan, repoId, path, f));
    const docs: ContextDoc[] = entries.map(([path, f], i) => ({
      path,
      kind: docKind(path)!,
      size: f.size,
      tokens: tokens[i] ?? null,
      ...(f.mtimeMs > 0 ? { updated_at: new Date(f.mtimeMs).toISOString() } : {}),
      used_by_agents: usage.get(path) ?? 0,
    }));
    return {
      docs,
      total_files: docs.length,
      total_tokens: docs.reduce((n, d) => n + (d.tokens ?? 0), 0),
      scanned_at: new Date().toISOString(),
      truncated: scan.truncated,
      state: scan.state,
    };
  }

  async getDoc(workspaceId: string, repoId: string, path: string): Promise<ContextDoc> {
    const scan = await this.scanRepo(workspaceId, repoId);
    const file = scan.files.get(path);
    if (!file || !scan.cloneRoot) throw new NotFoundError('Document not found');
    if (file.size > MAX_CONTEXT_DOC_BYTES) {
      throw new AppError('too_large', 'Document is larger than 256 KB', 413);
    }
    const res = await this.container.projectDocs.read(scan.cloneRoot, path, MAX_CONTEXT_DOC_BYTES);
    if (!res.ok) {
      if (res.reason === 'too_large') throw new AppError('too_large', 'Document is larger than 256 KB', 413);
      throw new NotFoundError('Document not found');
    }
    const usage = await this.usageCounts(workspaceId, repoId);
    return {
      path,
      kind: docKind(path)!,
      size: res.size,
      tokens: this.countDoc(repoId, path, file, res.content),
      ...(file.mtimeMs > 0 ? { updated_at: new Date(file.mtimeMs).toISOString() } : {}),
      used_by_agents: usage.get(path) ?? 0,
      content: res.content,
    };
  }

  // ------------------------------------------------------------------ agent

  async getAgentContext(workspaceId: string, agentId: string, repoId: string): Promise<AgentContext> {
    await this.assertAgent(workspaceId, agentId);
    const scan = await this.scanRepo(workspaceId, repoId);
    return this.buildAgentContext(workspaceId, agentId, repoId, scan);
  }

  async setAgentContext(
    workspaceId: string,
    agentId: string,
    repoId: string,
    paths: string[],
  ): Promise<AgentContext> {
    await this.assertAgent(workspaceId, agentId);
    const scan = await this.scanRepo(workspaceId, repoId);
    const existing = await this.repo.listAgentDocs(workspaceId, agentId, repoId);
    this.assertPathsAllowed(paths, scan, new Set(existing.map((d) => d.path)));
    await this.repo.replaceAgentDocs(workspaceId, agentId, repoId, paths);
    return this.buildAgentContext(workspaceId, agentId, repoId, scan);
  }

  // ------------------------------------------------------------------ skill

  async getSkillContext(workspaceId: string, skillId: string, repoId: string): Promise<SkillContext> {
    await this.assertSkill(workspaceId, skillId);
    const scan = await this.scanRepo(workspaceId, repoId);
    return this.buildSkillContext(workspaceId, skillId, repoId, scan);
  }

  async setSkillContext(
    workspaceId: string,
    skillId: string,
    repoId: string,
    paths: string[],
  ): Promise<SkillContext> {
    await this.assertSkill(workspaceId, skillId);
    const scan = await this.scanRepo(workspaceId, repoId);
    const existing = await this.repo.listSkillDocs(workspaceId, skillId, repoId);
    this.assertPathsAllowed(paths, scan, new Set(existing.map((d) => d.path)));
    await this.repo.replaceSkillDocs(workspaceId, skillId, repoId, paths);
    return this.buildSkillContext(workspaceId, skillId, repoId, scan);
  }

  // -------------------------------------------------------------- run time

  /** Best-effort: never throws. Any failure → every effective doc skipped as 'unreadable'. */
  async resolveForRun(
    workspaceId: string,
    agentId: string,
    repoId: string,
  ): Promise<ResolvedProjectContext> {
    let effective: string[] = [];
    try {
      const own = await this.repo.listAgentDocs(workspaceId, agentId, repoId);
      const skillRows = await this.repo.enabledSkillDocs(workspaceId, agentId, repoId);
      effective = effectiveDocs(own, groupSkills(skillRows)).map((d) => d.path);
      if (effective.length === 0) return resolved([], []);

      const repo = await this.repo.getRepo(workspaceId, repoId);
      if (!repo?.clonePath) {
        return resolved([], effective.map((path) => ({ path, reason: 'unreadable' as const })));
      }
      const skippedByPath = new Map<string, SpecSkipped>();
      const loaded: { path: string; content: string; tokens: number }[] = [];
      for (const path of effective) {
        const res = await this.container.projectDocs.read(repo.clonePath, path, MAX_CONTEXT_DOC_BYTES);
        if (!res.ok) {
          skippedByPath.set(path, { path, reason: res.reason });
          continue;
        }
        const tokens = this.container.tokenizer.count(formatSpecsBlock([{ path, content: res.content }])!);
        loaded.push({ path, content: res.content, tokens });
      }
      const { selected, overBudget } = selectWithinBudget(loaded, PROJECT_CONTEXT_TOKEN_BUDGET);
      // The joined block is a hair larger than the sum of its parts: enforce the real cap.
      while (
        selected.length > 0 &&
        this.container.tokenizer.count(formatSpecsBlock(selected)!) > PROJECT_CONTEXT_TOKEN_BUDGET
      ) {
        overBudget.push(selected.pop()!.path);
      }
      for (const path of overBudget) skippedByPath.set(path, { path, reason: 'over_budget' });
      const skipped = effective.filter((p) => skippedByPath.has(p)).map((p) => skippedByPath.get(p)!);
      return resolved(
        selected.map(({ path, content }) => ({ path, content })),
        skipped,
        selected.length > 0 ? this.container.tokenizer.count(formatSpecsBlock(selected)!) : 0,
      );
    } catch {
      return resolved([], effective.map((path) => ({ path, reason: 'unreadable' as const })));
    }
  }

  // ---------------------------------------------------------------- helpers

  private async assertAgent(workspaceId: string, agentId: string): Promise<void> {
    if (!(await this.repo.agentExists(workspaceId, agentId))) throw new NotFoundError('Agent not found');
  }

  private async assertSkill(workspaceId: string, skillId: string): Promise<void> {
    if (!(await this.repo.skillExists(workspaceId, skillId))) throw new NotFoundError('Skill not found');
  }

  private assertPathsAllowed(paths: string[], scan: Scan, already: Set<string>): void {
    const scanMap = new Map<string, { tooLarge: boolean }>();
    for (const [p, f] of scan.files) scanMap.set(p, { tooLarge: f.size > MAX_CONTEXT_DOC_BYTES });
    const invalid = attachmentErrors(paths, scanMap, already);
    if (invalid.length > 0) throw new ValidationError('Some documents cannot be attached', { invalid });
  }

  /** Workspace-checked repo + a fresh scan of its clone (500 cap, no symlinks). */
  private async scanRepo(workspaceId: string, repoId: string): Promise<Scan> {
    const repo = await this.repo.getRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    if (!repo.clonePath) return { state: 'not_cloned', cloneRoot: null, files: new Map(), truncated: false };
    const res = await this.container.projectDocs.scan(repo.clonePath, {
      maxFiles: MAX_CONTEXT_SCAN_FILES,
      accept: isContextDocPath,
      excludeDirs: CONTEXT_SCAN_EXCLUDED_DIRS,
    });
    return {
      state: 'ok',
      cloneRoot: repo.clonePath,
      files: new Map(res.files.map((f) => [f.path, { size: f.size, mtimeMs: f.mtimeMs }])),
      truncated: res.truncated,
    };
  }

  private async usageCounts(workspaceId: string, repoId: string): Promise<Map<string, number>> {
    const { own, viaSkills } = await this.repo.workspaceUsage(workspaceId, repoId);
    const agents = new Map<string, { own: OrderedPath[]; skillRows: SkillDocRow[] }>();
    const slot = (id: string) => {
      let a = agents.get(id);
      if (!a) agents.set(id, (a = { own: [], skillRows: [] }));
      return a;
    };
    for (const o of own) slot(o.agentId).own.push({ path: o.path, order: o.order });
    for (const s of viaSkills) slot(s.agentId).skillRows.push(s);
    return usedByAgentCounts(
      [...agents.values()].map((a) => ({ own: a.own, skills: groupSkills(a.skillRows) })),
    );
  }

  private countDoc(repoId: string, path: string, f: ScanFile, content: string): number {
    const key = `${repoId}\0${path}\0${f.size}\0${f.mtimeMs}`;
    const hit = this.tokenCache.get(key);
    if (hit !== undefined) return hit;
    const n = this.container.tokenizer.count(formatSpecsBlock([{ path, content }])!);
    if (this.tokenCache.size >= TOKEN_CACHE_MAX_ENTRIES) {
      const oldest = this.tokenCache.keys().next().value;
      if (oldest !== undefined) this.tokenCache.delete(oldest);
    }
    this.tokenCache.set(key, n);
    return n;
  }

  /** Tokens of a scanned file: null when too large or unreadable. Cached by size + mtime. */
  private async tokensForFile(scan: Scan, repoId: string, path: string, f: ScanFile): Promise<number | null> {
    if (f.size > MAX_CONTEXT_DOC_BYTES || !scan.cloneRoot) return null;
    const key = `${repoId}\0${path}\0${f.size}\0${f.mtimeMs}`;
    const hit = this.tokenCache.get(key);
    if (hit !== undefined) return hit;
    const res = await this.container.projectDocs.read(scan.cloneRoot, path, MAX_CONTEXT_DOC_BYTES);
    return res.ok ? this.countDoc(repoId, path, f, res.content) : null;
  }

  /** Status, tokens and kind of one attached path against the current scan. */
  private async docInfo(scan: Scan, repoId: string, path: string): Promise<DocInfo> {
    const gone: DocInfo = { status: 'missing', tokens: null, kind: null };
    if (!scan.cloneRoot) return gone;
    const f = scan.files.get(path);
    if (f) {
      if (f.size > MAX_CONTEXT_DOC_BYTES) return { status: 'too_large', tokens: null, kind: docKind(path) };
      const tokens = await this.tokensForFile(scan, repoId, path, f);
      return tokens === null ? gone : { status: 'ok', tokens, kind: docKind(path) };
    }
    if (!scan.truncated) return gone;
    // The scan was capped, so absence from it proves nothing: check the file itself.
    const res = await this.container.projectDocs.read(scan.cloneRoot, path, MAX_CONTEXT_DOC_BYTES);
    if (res.ok) {
      return { status: 'ok', tokens: this.countDoc(repoId, path, { size: res.size, mtimeMs: 0 }, res.content), kind: docKind(path) };
    }
    return res.reason === 'too_large' ? { status: 'too_large', tokens: null, kind: docKind(path) } : gone;
  }

  private async attachments(scan: Scan, repoId: string, rows: OrderedPath[]): Promise<ContextAttachment[]> {
    const infos = await this.mapLimited(rows, (r) => this.docInfo(scan, repoId, r.path));
    return rows.map((r, i) => ({ path: r.path, order: r.order, ...infos[i]! }));
  }

  private async buildAgentContext(
    workspaceId: string,
    agentId: string,
    repoId: string,
    scan: Scan,
  ): Promise<AgentContext> {
    const own = await this.repo.listAgentDocs(workspaceId, agentId, repoId);
    const skillRows = await this.repo.enabledSkillDocs(workspaceId, agentId, repoId);
    const effective = effectiveDocs(own, groupSkills(skillRows));
    const attached = await this.attachments(scan, repoId, own);
    const inheritedDocs = effective.filter((d) => !d.own);
    const inheritedInfos = await this.mapLimited(inheritedDocs, (d) => this.docInfo(scan, repoId, d.path));
    const inherited = inheritedDocs.map((d, i) => ({
      path: d.path,
      tokens: inheritedInfos[i]!.tokens,
      status: inheritedInfos[i]!.status,
      via_skills: d.viaSkills,
    }));
    const tokenByPath = new Map<string, number>();
    for (const a of attached) if (a.status === 'ok') tokenByPath.set(a.path, a.tokens ?? 0);
    for (const i of inherited) if (i.status === 'ok') tokenByPath.set(i.path, i.tokens ?? 0);
    let total = 0;
    for (const n of tokenByPath.values()) total += n;
    return { attached, inherited, total_tokens: total };
  }

  private async buildSkillContext(
    workspaceId: string,
    skillId: string,
    repoId: string,
    scan: Scan,
  ): Promise<SkillContext> {
    const rows = await this.repo.listSkillDocs(workspaceId, skillId, repoId);
    const attached = await this.attachments(scan, repoId, rows);
    return {
      attached,
      total_tokens: attached.reduce((n, a) => n + (a.status === 'ok' ? (a.tokens ?? 0) : 0), 0),
      used_by_agents: await this.repo.countAgentsLinkingSkill(workspaceId, skillId),
    };
  }

  private async mapLimited<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
    const out: R[] = [];
    for (let i = 0; i < items.length; i += READ_CONCURRENCY) {
      out.push(...(await Promise.all(items.slice(i, i + READ_CONCURRENCY).map(fn))));
    }
    return out;
  }
}

/** Group skill doc rows (already ordered by agent skill order) into per-skill lists. */
function groupSkills(rows: SkillDocRow[]): SkillDocs[] {
  const bySkill = new Map<string, SkillDocs>();
  for (const r of rows) {
    let s = bySkill.get(r.skillId);
    if (!s) bySkill.set(r.skillId, (s = { skillName: r.skillName, paths: [] }));
    s.paths.push({ path: r.path, order: r.order });
  }
  return [...bySkill.values()];
}

function resolved(
  specs: { path: string; content: string }[],
  skipped: SpecSkipped[],
  tokens = 0,
): ResolvedProjectContext {
  return {
    specs,
    read: specs.map((s) => s.path),
    skipped,
    logLine: projectContextLogLine(specs.length, tokens, skipped),
  };
}
