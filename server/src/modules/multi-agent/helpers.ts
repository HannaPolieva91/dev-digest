/** Pure grouping of the findings of one multi-run (no IO, no model call). */
import type { AgentColumn, Conflict, Severity } from '@devdigest/shared';

type ColumnFinding = AgentColumn['findings'][number];

const SEVERITY_RANK: Record<Severity, number> = { CRITICAL: 3, WARNING: 2, SUGGESTION: 1 };

/** Titles sharing at least this part of their distinct words are similar. */
const TITLE_SIMILARITY = 0.3;

function words(title: string): Set<string> {
  return new Set(title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
}

/** Shared distinct words / all distinct words of both titles; 0 when empty. */
function titleSimilarity(a: string, b: string): number {
  const first = words(a);
  const second = words(b);
  const union = new Set([...first, ...second]).size;
  if (union === 0) return 0;
  const shared = [...first].filter((w) => second.has(w)).length;
  return shared / union;
}

function matches(a: ColumnFinding, b: ColumnFinding): boolean {
  return (
    a.file === b.file &&
    a.start_line <= b.end_line &&
    b.start_line <= a.end_line &&
    (a.category === b.category || titleSimilarity(a.title, b.title) >= TITLE_SIMILARITY)
  );
}

/** The most severe finding, the first one on a tie. */
function mostSevere(findings: ColumnFinding[]): ColumnFinding | undefined {
  return findings.reduce<ColumnFinding | undefined>(
    (top, f) => (!top || SEVERITY_RANK[f.severity] > SEVERITY_RANK[top.severity] ? f : top),
    undefined,
  );
}

/**
 * Connected components of matching findings across the finished columns, each
 * with one take per column. Fewer than two finished columns → nothing to compare.
 */
export function groupFindings(columns: AgentColumn[]): Conflict[] {
  const done = columns.filter((c) => c.status === 'done');
  if (done.length < 2) return [];

  let groups: ColumnFinding[][] = [];
  for (const finding of done.flatMap((c) => c.findings)) {
    const linked = groups.filter((g) => g.some((other) => matches(finding, other)));
    groups = [...groups.filter((g) => !linked.includes(g)), [...linked.flat(), finding]];
  }

  // Merging reorders a group's members, so restore column order for the ties.
  const order = done.flatMap((c) => c.findings);
  return groups
    .map((group): Conflict => {
      const members = order.filter((f) => group.includes(f));
      const takes = done.map((column): Conflict['takes'][number] => {
        const own = column.findings.filter((f) => group.includes(f));
        const top = mostSevere(own);
        return {
          agent_id: column.agent_id,
          run_id: column.run_id,
          finding_ids: own.map((f) => f.id),
          persona: column.agent_name,
          verdict: top?.severity ?? 'ignored',
          note: top?.title ?? '',
        };
      });
      return {
        file: members[0]!.file,
        line: Math.min(...members.map((f) => f.start_line)),
        end_line: Math.max(...members.map((f) => f.end_line)),
        title: mostSevere(members)!.title,
        is_conflict: new Set(takes.map((t) => t.verdict)).size > 1,
        takes,
      };
    })
    .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}
