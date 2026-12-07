import { z } from 'zod';
import {
  ApiActiveRun,
  ApiAgent,
  ApiBlast,
  ApiConvention,
  ApiPull,
  ApiRepo,
  ApiReviewRunResponse,
  ApiReview,
  ApiRun,
  type ApiStartedRun,
} from '../core/api-types.js';
import { ToolError } from '../core/domain/errors.js';
import type { DevDigestApi } from '../core/ports.js';

export interface FetchDevDigestApiOptions {
  baseUrl: string;
  timeoutMs: number;
  fetchFn?: typeof fetch;
}

interface RequestSpec {
  method: 'GET' | 'POST';
  path: string;
  /** Human noun used in the 404 message ("that repo", "that pull request"). */
  what: string;
  body?: unknown;
}

const ErrorEnvelope = z.object({
  error: z.object({ code: z.string().optional(), message: z.string().optional() }),
});

const isTimeout = (e: unknown): boolean =>
  e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');

/** Infrastructure adapter: DevDigest REST API over fetch. Every failure becomes a ToolError. */
export class FetchDevDigestApi implements DevDigestApi {
  readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(opts: FetchDevDigestApiOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.timeoutMs = opts.timeoutMs;
    this.fetchFn = opts.fetchFn ?? fetch;
  }

  listAgents(): Promise<z.infer<typeof ApiAgent>[]> {
    return this.request({ method: 'GET', path: '/agents', what: 'the agents' }, z.array(ApiAgent));
  }

  listRepos(): Promise<z.infer<typeof ApiRepo>[]> {
    return this.request({ method: 'GET', path: '/repos', what: 'the repos' }, z.array(ApiRepo));
  }

  listPulls(repoId: string): Promise<z.infer<typeof ApiPull>[]> {
    return this.request(
      { method: 'GET', path: `/repos/${encodeURIComponent(repoId)}/pulls`, what: 'that repo' },
      z.array(ApiPull),
    );
  }

  async startReview(pullId: string, agentId: string): Promise<ApiStartedRun> {
    const res = await this.request(
      {
        method: 'POST',
        path: `/pulls/${encodeURIComponent(pullId)}/review`,
        what: 'that pull request or agent',
        body: { agentId },
      },
      ApiReviewRunResponse,
    );
    const first = res.runs[0];
    if (!first) throw this.badResponse(`/pulls/${pullId}/review`);
    return first;
  }

  listRuns(pullId: string): Promise<z.infer<typeof ApiRun>[]> {
    return this.request(
      { method: 'GET', path: `/pulls/${encodeURIComponent(pullId)}/runs`, what: 'that pull request' },
      z.array(ApiRun),
    );
  }

  listActiveRuns(pullId: string): Promise<z.infer<typeof ApiActiveRun>[]> {
    return this.request(
      {
        method: 'GET',
        path: `/pulls/${encodeURIComponent(pullId)}/runs/active`,
        what: 'that pull request',
      },
      z.array(ApiActiveRun),
    );
  }

  listReviews(pullId: string): Promise<z.infer<typeof ApiReview>[]> {
    return this.request(
      { method: 'GET', path: `/pulls/${encodeURIComponent(pullId)}/reviews`, what: 'that pull request' },
      z.array(ApiReview),
    );
  }

  listConventions(repoId: string): Promise<z.infer<typeof ApiConvention>[]> {
    return this.request(
      { method: 'GET', path: `/repos/${encodeURIComponent(repoId)}/conventions`, what: 'that repo' },
      z.array(ApiConvention),
    );
  }

  getBlastRadius(pullId: string): Promise<z.infer<typeof ApiBlast>> {
    return this.request(
      { method: 'GET', path: `/pulls/${encodeURIComponent(pullId)}/blast`, what: 'that pull request' },
      ApiBlast,
    );
  }

  private badResponse(path: string): ToolError {
    return new ToolError(
      'api_bad_response',
      `DevDigest API returned an unexpected response for ${path}; devdigest-mcp may be out of date with the API. See mcp-server/README.md.`,
    );
  }

  private async request<S extends z.ZodType>(spec: RequestSpec, schema: S): Promise<z.output<S>> {
    const { method, path } = spec;
    const headers: Record<string, string> = { Accept: 'application/json' };
    const init: RequestInit = { method, headers, signal: AbortSignal.timeout(this.timeoutMs) };
    if (spec.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(spec.body);
    }

    let res: Response;
    let text: string;
    try {
      res = await this.fetchFn(`${this.baseUrl}${path}`, init);
      text = await res.text();
    } catch (e) {
      if (isTimeout(e)) {
        throw new ToolError(
          'api_timeout',
          `DevDigest API did not answer within ${Math.round(this.timeoutMs / 1000)} s (${method} ${path}). Check the API terminal for errors, then retry.`,
        );
      }
      throw new ToolError(
        'api_unreachable',
        `DevDigest API is not reachable at ${this.baseUrl}. Start it with ./scripts/dev.sh, then retry.`,
      );
    }

    if (!res.ok) throw this.mapStatus(res.status, text, spec);

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw this.badResponse(path);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw this.badResponse(path);
    return parsed.data;
  }

  private mapStatus(status: number, text: string, spec: RequestSpec): ToolError {
    let code = 'unknown';
    let message = 'no details';
    try {
      const env = ErrorEnvelope.safeParse(JSON.parse(text));
      if (env.success) {
        code = env.data.error.code ?? code;
        message = env.data.error.message ?? message;
      }
    } catch {
      // non-JSON error body: keep the defaults
    }

    if (status === 403 && (code === 'forbidden_host' || code === 'forbidden_origin')) {
      return new ToolError(
        'api_forbidden_host',
        `DevDigest API rejected this client (${code}). Set DEVDIGEST_API_URL to http://127.0.0.1:3001 in .mcp.json, or add the host to API_ALLOWED_HOSTS.`,
      );
    }
    if (status === 429) {
      return new ToolError(
        'api_rate_limited',
        'DevDigest rate limit hit (review starts are limited to 10/min). Wait a minute, or call get_findings for a run that already exists.',
      );
    }
    if (status === 404) {
      return new ToolError(
        'api_error',
        `DevDigest no longer has ${spec.what} (${message}). Call the tool again so it re-resolves repo, PR and agent.`,
      );
    }
    return new ToolError(
      'api_error',
      `DevDigest API error ${status} ${code}: ${message}. Check the API logs, then retry once.`,
    );
  }
}
