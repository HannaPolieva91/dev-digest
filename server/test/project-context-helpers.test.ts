import { describe, it, expect } from 'vitest';
import {
  docKind,
  effectiveDocs,
  usedByAgentCounts,
  selectWithinBudget,
  attachmentErrors,
  projectContextLogLine,
} from '../src/modules/project-context/helpers.js';

const op = (...paths: string[]) => paths.map((path, order) => ({ path, order }));

describe('docKind', () => {
  it('uses the nearest specs/docs/insights segment and .md only', () => {
    expect(docKind('specs/a.md')).toBe('specs');
    expect(docKind('docs/specs/a.md')).toBe('specs');
    expect(docKind('insights/docs/x.md')).toBe('docs');
    expect(docKind('.devdigest/specs/a.MD')).toBe('specs');
    expect(docKind('src/a.md')).toBeNull();
    expect(docKind('docs/a.txt')).toBeNull();
  });
});

describe('effectiveDocs', () => {
  it('own first (saved order), then skills in order, deduped with provenance', () => {
    const out = effectiveDocs(
      [{ path: 'a', order: 1 }, { path: 'b', order: 0 }],
      [
        { skillName: 'S1', paths: op('a', 'c') },
        { skillName: 'S2', paths: op('c', 'd') },
      ],
    );
    expect(out.map((d) => d.path)).toEqual(['b', 'a', 'c', 'd']);
    const a = out.find((d) => d.path === 'a')!;
    expect(a.own).toBe(true);
    expect(a.viaSkills).toEqual(['S1']);
    expect(out.find((d) => d.path === 'c')!.viaSkills).toEqual(['S1', 'S2']);
  });
});

describe('usedByAgentCounts', () => {
  it('counts an agent once even when the doc is own and via a skill', () => {
    const m = usedByAgentCounts([
      { own: op('a'), skills: [{ skillName: 'S', paths: op('a', 'b') }] },
      { own: [], skills: [{ skillName: 'S', paths: op('b') }] },
    ]);
    expect(m.get('a')).toBe(1);
    expect(m.get('b')).toBe(2);
  });
});

describe('selectWithinBudget', () => {
  it('skips a doc that would exceed the budget but keeps trying', () => {
    const r = selectWithinBudget(
      [{ path: 'a', tokens: 9000 }, { path: 'b', tokens: 8000 }, { path: 'c', tokens: 5000 }],
      16000,
    );
    expect(r.selected.map((d) => d.path)).toEqual(['a', 'c']);
    expect(r.overBudget).toEqual(['b']);
  });
});

describe('attachmentErrors', () => {
  it('rejects new unscanned / too-large paths, accepts already-attached ones', () => {
    const scan = new Map([['big.md', { tooLarge: true }], ['ok.md', { tooLarge: false }]]);
    expect(
      attachmentErrors(['new.md', 'big.md', 'ok.md', 'gone.md'], scan, new Set(['gone.md'])),
    ).toEqual([
      { path: 'new.md', reason: 'not_in_scan' },
      { path: 'big.md', reason: 'too_large' },
    ]);
  });
});

describe('projectContextLogLine', () => {
  it('formats injected and skipped docs', () => {
    expect(projectContextLogLine(2, 317, [{ path: 'specs/old.md', reason: 'missing' }])).toBe(
      'Project context: 2 doc(s) injected (~317 tokens); skipped: specs/old.md — missing',
    );
    expect(projectContextLogLine(0, 0, [])).toBe('Project context: none attached');
  });
});
