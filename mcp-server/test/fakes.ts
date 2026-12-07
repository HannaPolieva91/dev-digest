import type {
  ApiActiveRun,
  ApiAgent,
  ApiBlast,
  ApiConvention,
  ApiFinding,
  ApiPull,
  ApiRepo,
  ApiReview,
  ApiRun,
  ApiStartedRun,
} from '../src/core/api-types.js';
import type { Clock, CoreDeps, DevDigestApi } from '../src/core/ports.js';

export class FakeClock implements Clock {
  t = 0;
  sleeps: number[] = [];
  now(): number {
    return this.t;
  }
  async sleep(ms: number, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    this.sleeps.push(ms);
    this.t += ms;
  }
}

export interface FakeApiData {
  agents: ApiAgent[];
  repos: ApiRepo[];
  pulls: Record<string, ApiPull[]>;
  active: ApiActiveRun[];
  /** Called with the 1-based number of the listRuns call. */
  runs: (call: number) => ApiRun[];
  reviews: ApiReview[];
  conventions: ApiConvention[];
  started: ApiStartedRun;
  blast: ApiBlast;
  startError?: Error;
}

export class FakeApi implements DevDigestApi {
  readonly baseUrl = 'http://fake';
  calls: string[] = [];
  data: FakeApiData;

  constructor(data: Partial<FakeApiData> = {}) {
    this.data = {
      agents: [agent()],
      repos: [repo()],
      pulls: { r1: [{ id: 'p1', number: 7, title: 't' }] },
      active: [],
      runs: () => [],
      reviews: [],
      conventions: [],
      started: { run_id: 'run1', agent_id: 'a1', agent_name: 'Alpha' },
      blast: blast(),
      ...data,
    };
  }

  count(prefix: string): number {
    return this.calls.filter((c) => c.startsWith(prefix)).length;
  }

  async listAgents(): Promise<ApiAgent[]> {
    this.calls.push('listAgents');
    return this.data.agents;
  }
  async listRepos(): Promise<ApiRepo[]> {
    this.calls.push('listRepos');
    return this.data.repos;
  }
  async listPulls(repoId: string): Promise<ApiPull[]> {
    this.calls.push(`listPulls:${repoId}`);
    return this.data.pulls[repoId] ?? [];
  }
  async startReview(pullId: string, agentId: string): Promise<ApiStartedRun> {
    this.calls.push(`startReview:${pullId}:${agentId}`);
    if (this.data.startError) throw this.data.startError;
    return this.data.started;
  }
  async listRuns(pullId: string): Promise<ApiRun[]> {
    this.calls.push(`listRuns:${pullId}`);
    return this.data.runs(this.count('listRuns'));
  }
  async listActiveRuns(pullId: string): Promise<ApiActiveRun[]> {
    this.calls.push(`listActiveRuns:${pullId}`);
    return this.data.active;
  }
  async listReviews(pullId: string): Promise<ApiReview[]> {
    this.calls.push(`listReviews:${pullId}`);
    return this.data.reviews;
  }
  async listConventions(repoId: string): Promise<ApiConvention[]> {
    this.calls.push(`listConventions:${repoId}`);
    return this.data.conventions;
  }
  async getBlastRadius(pullId: string): Promise<ApiBlast> {
    this.calls.push(`getBlastRadius:${pullId}`);
    return this.data.blast;
  }
}

export function makeDeps(api: FakeApi, over: Partial<CoreDeps> = {}): CoreDeps & { clock: FakeClock } {
  return { api, clock: new FakeClock(), runDeadlineMs: 10_000, pollIntervalMs: 1000, ...over } as CoreDeps & {
    clock: FakeClock;
  };
}

// ---- builders -----------------------------------------------------------------------------

export const agent = (o: Partial<ApiAgent> = {}): ApiAgent => ({
  id: 'a1',
  name: 'Alpha',
  description: '',
  provider: 'openrouter',
  model: 'm',
  enabled: true,
  ...o,
});

export const repo = (o: Partial<ApiRepo> = {}): ApiRepo => ({
  id: 'r1',
  owner: 'Acme',
  name: 'Widgets',
  full_name: 'Acme/Widgets',
  ...o,
});

export const finding = (o: Partial<ApiFinding> = {}): ApiFinding => ({
  id: 'f1',
  severity: 'WARNING',
  category: 'bug',
  title: 'title',
  file: 'src/a.ts',
  start_line: 1,
  end_line: 1,
  rationale: 'why',
  suggestion: null,
  confidence: 0.5,
  kind: 'issue',
  dismissed_at: null,
  ...o,
});

export const review = (o: Partial<ApiReview> = {}): ApiReview => ({
  id: 'rv1',
  agent_id: 'a1',
  run_id: 'run1',
  agent_name: 'Alpha',
  kind: 'review',
  verdict: 'comment',
  summary: 'sum',
  score: 80,
  created_at: '2026-01-01T00:00:00Z',
  findings: [],
  ...o,
});

export const run = (o: Partial<ApiRun> = {}): ApiRun => ({
  run_id: 'run1',
  agent_id: 'a1',
  agent_name: 'Alpha',
  status: 'running',
  error: null,
  ...o,
});

export const convention = (o: Partial<ApiConvention> = {}): ApiConvention => ({
  id: 'c1',
  rule: 'rule',
  evidence_path: 'src/x.ts',
  confidence: 0.9,
  status: 'accepted',
  start_line: null,
  end_line: null,
  ...o,
});

export const blast = (o: Partial<ApiBlast> = {}): ApiBlast => ({
  changed_symbols: [{ name: 'handler', file: 'src/h.ts', kind: 'function' }],
  downstream: [
    {
      symbol: 'handler',
      callers: [{ name: 'route', file: 'src/a.ts', line: 12 }],
      endpoints_affected: ['GET /x'],
      crons_affected: [],
    },
  ],
  summary: '1 changed symbol, 1 caller, 1 endpoint',
  stats: { changed_files: 1, symbols: 1, callers: 1, endpoints: 1, crons: 0 },
  degraded: false,
  reason: null,
  ...o,
});
