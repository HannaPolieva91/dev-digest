import type {
  ApiActiveRun,
  ApiAgent,
  ApiBlast,
  ApiConvention,
  ApiPull,
  ApiRepo,
  ApiReview,
  ApiRun,
  ApiStartedRun,
} from './api-types.js';

/**
 * Everything core needs from the DevDigest API, shaped by use case (not by REST paths).
 * Implemented by `http/fetch-api.ts`; tests inject a fake. Failures are thrown as `ToolError`.
 */
export interface DevDigestApi {
  readonly baseUrl: string;
  listAgents(): Promise<ApiAgent[]>;
  listRepos(): Promise<ApiRepo[]>;
  listPulls(repoId: string): Promise<ApiPull[]>;
  startReview(pullId: string, agentId: string): Promise<ApiStartedRun>;
  listRuns(pullId: string): Promise<ApiRun[]>;
  listActiveRuns(pullId: string): Promise<ApiActiveRun[]>;
  listReviews(pullId: string): Promise<ApiReview[]>;
  listConventions(repoId: string): Promise<ApiConvention[]>;
  getBlastRadius(pullId: string): Promise<ApiBlast>;
}

export interface Clock {
  now(): number;
  /** Resolves after `ms`, or rejects when `signal` aborts. */
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

export interface CoreDeps {
  api: DevDigestApi;
  clock: Clock;
  runDeadlineMs: number;
  pollIntervalMs: number;
}
