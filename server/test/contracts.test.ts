import { describe, it, expect } from 'vitest';
import {
  Review,
  Finding,
  ConventionCandidate,
  ConventionExtractionResult,
  Intent,
  BlastRadius,
  Risks,
  PrHistory,
  SmartDiff,
  SmartDiffRole,
  Conformance,
  Onboarding,
  EvalRun,
  MemoryItem,
  RunTrace,
  ContextPath,
  SetContextBody,
  Settings,
  Repo,
  PrDetail,
  PrBrief,
  PrBriefResponse,
} from '@devdigest/shared';

/**
 * Contract tests — parse/round-trip the fixtures from data.jsx/data2.jsx
 * so feature agents can rely on the schemas matching the prototype data.
 */
describe('AI contracts parse fixtures', () => {
  it('Review + Finding (data.jsx VERDICT/FINDINGS)', () => {
    const review = Review.parse({
      verdict: 'request_changes',
      summary: 'Two blockers before merge.',
      score: 61,
      findings: [
        {
          id: 'f1',
          severity: 'CRITICAL',
          category: 'security',
          title: 'Hardcoded Stripe secret key in commit',
          file: 'src/config.ts',
          start_line: 12,
          end_line: 12,
          rationale: 'Line 12 contains a literal `sk_live_` Stripe key.',
          suggestion: 'Move to env and rotate.',
          confidence: 0.98,
          kind: 'secret_leak',
        },
      ],
    });
    expect(review.findings).toHaveLength(1);
    expect(review.score).toBe(61);
  });

  it('lethal-trifecta Finding variant', () => {
    const f = Finding.parse({
      id: 'f2',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Lethal trifecta',
      file: 'src/api/public/webhooks.ts',
      start_line: 61,
      end_line: 74,
      rationale: 'all three legs present',
      confidence: 0.79,
      kind: 'lethal_trifecta',
      trifecta_components: ['private_data_access', 'untrusted_input', 'exfil_path'],
      evidence: [{ component: 'untrusted_input', file: 'src/api/public/webhooks.ts', line: 61 }],
    });
    expect(f.trifecta_components).toContain('exfil_path');
  });

  it('Intent / BlastRadius / Risks / PrHistory', () => {
    expect(() =>
      Intent.parse({ intent: 'x', in_scope: ['a'], out_of_scope: ['b'] }),
    ).not.toThrow();
    expect(() =>
      BlastRadius.parse({
        changed_symbols: [{ name: 'rateLimit', file: 'a.ts', kind: 'function' }],
        downstream: [
          {
            symbol: 'rateLimit',
            callers: [{ name: 'publicRouter', file: 'b.ts', line: 23 }],
            endpoints_affected: ['GET /x'],
            crons_affected: ['c'],
          },
        ],
        summary: 's',
      }),
    ).not.toThrow();
    expect(() =>
      Risks.parse({
        risks: [{ kind: 'security', title: 't', explanation: 'e', severity: 'high', file_refs: [] }],
      }),
    ).not.toThrow();
    expect(() =>
      PrHistory.parse({
        history: [
          {
            pr_number: 401,
            title: 't',
            merged_at: '2026-03-18',
            author: 'a',
            files_overlap: [],
            notes: 'n',
          },
        ],
      }),
    ).not.toThrow();
  });

  it('SmartDiff (data.jsx DIFF)', () => {
    const d = SmartDiff.parse({
      groups: [
        {
          role: 'core',
          files: [{ path: 'a.ts', additions: 84, deletions: 0, finding_lines: [28, 52] }],
        },
      ],
      split_suggestion: { too_big: false, total_lines: 285, proposed_splits: [] },
    });
    expect(d.groups[0]!.role).toBe('core');
  });

  it('SmartDiff accepts tests/docs roles and rejects unknown ones', () => {
    expect(SmartDiffRole.options).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
    const file = { path: 'a.ts', additions: 1, deletions: 0, finding_lines: [] };
    const split_suggestion = { too_big: false, total_lines: 1, proposed_splits: [] };
    const ok = SmartDiff.parse({
      groups: [
        { role: 'tests', files: [file] },
        { role: 'docs', files: [file] },
      ],
      split_suggestion,
    });
    expect(ok.groups.map((g) => g.role)).toEqual(['tests', 'docs']);
    expect(() =>
      SmartDiff.parse({ groups: [{ role: 'misc', files: [file] }], split_suggestion }),
    ).toThrow();
  });

  it('Conformance / Onboarding / EvalRun / MemoryItem', () => {
    expect(() =>
      Conformance.parse({
        spec_id: 's1',
        spec_title: 'Spec',
        items: [{ requirement: 'r', status: 'implemented' }],
        completeness_pct: 80,
      }),
    ).not.toThrow();
    expect(() =>
      Onboarding.parse({
        sections: [{ kind: 'architecture', title: 'T', body: 'b', links: [] }],
      }),
    ).not.toThrow();
    expect(() =>
      EvalRun.parse({
        recall: 0.82,
        precision: 0.91,
        citation_accuracy: 0.95,
        traces_passed: 17,
        traces_total: 20,
        duration_ms: 12000,
        cost_usd: 0.23,
        per_trace: [{ name: 't01', pass: true, expected: 'x', actual: 'x' }],
      }),
    ).not.toThrow();
    expect(() =>
      MemoryItem.parse({
        content: 'c',
        scope: 'team',
        kind: 'decision',
        confidence: 0.92,
        sources: [{ pr: 401, context: 'ctx' }],
      }),
    ).not.toThrow();
  });

  it('RunTrace (data2.jsx TRACE single-document)', () => {
    const trace = RunTrace.parse({
      config: { agent: 'Security Reviewer', version: 'v7', model: 'gpt-4.1', pr: 482, source: 'local' },
      stats: { duration_ms: 8200, tokens_in: 14820, tokens_out: 1240, cost_usd: 0.06, findings: 3, grounding: '3/3 passed' },
      prompt_assembly: { system: 's', user: 'u' },
      tool_calls: [{ tool: 'read_file', args: "'src/config.ts'", meta: '1,240 bytes', ms: 120 }],
      raw_output: '{}',
      memory_pulled: [{ pr: 288, text: 'verified via stripe-signature' }],
      specs_read: ['specs/security-baseline.md'],
      log: [{ t: '00.00', kind: 'info', msg: 'started' }],
    });
    expect(trace.tool_calls).toHaveLength(1);
  });

  it('RunTrace without stats.cost_usd still parses (pre-M1 run_traces jsonb)', () => {
    const trace = RunTrace.parse({
      config: { agent: 'Sec', version: '1', model: 'gpt-4.1', pr: 1, source: 'local' },
      stats: { duration_ms: 1, tokens_in: 1, tokens_out: 1, findings: 0, grounding: '0/0 passed' },
      prompt_assembly: { system: 's', user: 'u' },
      tool_calls: [],
      raw_output: '{}',
      memory_pulled: [],
      specs_read: [],
      log: [],
    });
    expect(trace.stats.cost_usd).toBeUndefined();
  });
});

describe('platform DTOs', () => {
  it('Settings defaults + passthrough', () => {
    const s = Settings.parse({ extra_key: 'x' });
    expect(s.theme).toBe('dark');
    expect((s as Record<string, unknown>).extra_key).toBe('x');
  });

  it('Repo + PrDetail', () => {
    expect(() =>
      Repo.parse({
        id: 'r1',
        workspace_id: 'w1',
        owner: 'acme',
        name: 'payments-api',
        full_name: 'acme/payments-api',
        default_branch: 'main',
        clone_path: null,
        last_polled_at: null,
        created_by: null,
      }),
    ).not.toThrow();
    expect(() =>
      PrDetail.parse({
        number: 482,
        title: 't',
        author: 'a',
        branch: 'b',
        base: 'main',
        head_sha: 'sha',
        additions: 1,
        deletions: 0,
        files_count: 1,
        status: 'open',
        files: [],
        commits: [],
      }),
    ).not.toThrow();
  });
});

describe('conventions contracts', () => {
  const candidate = {
    id: 'c1',
    rule: 'Use async/await.',
    evidence_path: 'src/a.ts',
    evidence_snippet: 'const a = await load();',
    confidence: 0.9,
    status: 'pending',
    start_line: 1,
    end_line: 3,
    commit_sha: 'a1b2c3d4',
    github_url: 'https://github.com/o/r/blob/a1b2c3d4/src/a.ts#L1-L3',
  };

  it('ConventionExtractionResult carries candidates and counts', () => {
    const result = ConventionExtractionResult.parse({ candidates: [candidate], found: 2, dropped: 1 });
    expect(result.candidates[0]!.status).toBe('pending');
  });

  it('rejects an unknown status and the old accepted flag', () => {
    expect(ConventionCandidate.safeParse({ ...candidate, status: 'done' }).success).toBe(false);
    const { status: _status, ...legacy } = candidate;
    expect(ConventionCandidate.safeParse({ ...legacy, accepted: true }).success).toBe(false);
  });
});

describe('project context contracts', () => {
  const baseTrace = {
    config: { agent: 'Sec', version: '1', model: 'gpt-4.1', pr: 1, source: 'local' },
    stats: { duration_ms: 1, tokens_in: 1, tokens_out: 1, findings: 0, grounding: '0/0 passed' },
    prompt_assembly: { system: 's', user: 'u' },
    tool_calls: [],
    raw_output: '{}',
    memory_pulled: [],
    specs_read: [],
    log: [],
  };

  it('RunTrace without specs_skipped / specs_tokens still parses (EC-14)', () => {
    const trace = RunTrace.parse(baseTrace);
    expect(trace.specs_skipped).toBeUndefined();
    expect(trace.prompt_assembly.specs_tokens).toBeUndefined();
  });

  it('RunTrace accepts specs_skipped and specs_tokens, rejects an unknown reason', () => {
    const ok = RunTrace.parse({
      ...baseTrace,
      prompt_assembly: { system: 's', user: 'u', specs_tokens: 317 },
      specs_skipped: [{ path: 'specs/old.md', reason: 'missing' }],
    });
    expect(ok.specs_skipped).toEqual([{ path: 'specs/old.md', reason: 'missing' }]);
    expect(ok.prompt_assembly.specs_tokens).toBe(317);
    expect(
      RunTrace.safeParse({ ...baseTrace, specs_skipped: [{ path: 'specs/old.md', reason: 'gone' }] }).success,
    ).toBe(false);
  });

  it('ContextPath rejects unsafe paths and accepts valid ones (EC-7)', () => {
    for (const bad of ['/etc/x.md', 'docs/../x.md', 'docs\\x.md', 'docs/a\u0000.md', 'docs/"x".md', 'a'.repeat(301), '']) {
      expect(ContextPath.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
    expect(ContextPath.safeParse('.devdigest/specs/a.md').success).toBe(true);
    expect(ContextPath.safeParse('a'.repeat(300)).success).toBe(true);
  });

  it('SetContextBody rejects 21 paths and duplicate paths', () => {
    const repoId = '11111111-1111-4111-8111-111111111111';
    const many = Array.from({ length: 21 }, (_, i) => `docs/${i}.md`);
    expect(SetContextBody.safeParse({ repoId, paths: many }).success).toBe(false);
    expect(SetContextBody.safeParse({ repoId, paths: many.slice(0, 20) }).success).toBe(true);
    expect(SetContextBody.safeParse({ repoId, paths: ['docs/a.md', 'docs/a.md'] }).success).toBe(false);
  });
});

describe('PrBrief contract', () => {
  const full = {
    summary: 'Adds retry to the webhook handler.',
    intent: { intent: 'Retry webhooks', in_scope: ['retry'], out_of_scope: [] },
    blast: {
      changed_symbols: [{ name: 'handleWebhook', file: 'src/a.ts', kind: 'function' }],
      downstream: [],
      summary: '1 symbol changed',
    },
    risks: {
      risks: [
        { kind: 'data', title: 'Double send', explanation: 'May resend.', severity: 'high', file_refs: ['src/a.ts'] },
      ],
    },
    review_focus: [{ file: 'src/a.ts', line: 12, reason: 'Core change' }],
    head_sha: 'a1b2c3d4e5f6',
    generated_at: '2026-12-12T10:00:00+01:00',
    missing_inputs: [],
  };
  const empty = {
    ...full,
    intent: null,
    blast: null,
    risks: { risks: [] },
    review_focus: [],
    missing_inputs: ['intent', 'blast', 'specs'],
  };

  it('parses a full brief', () => {
    expect(PrBrief.safeParse(full).success).toBe(true);
  });

  it('parses a brief without intent, blast, risks or focus', () => {
    expect(PrBrief.safeParse(empty).success).toBe(true);
  });

  it('rejects invalid briefs', () => {
    const bad: Record<string, unknown> = {
      'empty summary': { ...full, summary: '' },
      'risk without refs': {
        ...full,
        risks: { risks: [{ ...full.risks.risks[0], file_refs: [] }] },
      },
      'focus line 0': { ...full, review_focus: [{ file: 'a.ts', line: 0, reason: 'r' }] },
      'focus empty reason': { ...full, review_focus: [{ file: 'a.ts', line: 1, reason: '' }] },
      'duplicate missing_inputs': { ...full, missing_inputs: ['specs', 'specs'] },
      'unknown missing_inputs': { ...full, missing_inputs: ['history'] },
      'empty head_sha': { ...full, head_sha: '' },
      'bad generated_at': { ...full, generated_at: 'yesterday' },
    };
    for (const [name, v] of Object.entries(bad)) {
      expect(PrBrief.safeParse(v).success, name).toBe(false);
    }
  });

  it('rejects the old shape without summary', () => {
    const old = { intent: full.intent, blast: full.blast, risks: full.risks, history: { history: [] } };
    expect(PrBrief.safeParse(old).success).toBe(false);
  });

  it('PrBriefResponse requires stale', () => {
    expect(PrBriefResponse.safeParse(full).success).toBe(false);
    expect(PrBriefResponse.safeParse({ ...full, stale: true }).success).toBe(true);
  });
});
