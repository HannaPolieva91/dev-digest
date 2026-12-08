export type ToolErrorCode =
  | 'api_unreachable'
  | 'api_timeout'
  | 'api_forbidden_host'
  | 'api_rate_limited'
  | 'api_error'
  | 'api_bad_response'
  | 'no_repos'
  | 'repo_not_found'
  | 'pr_not_found'
  | 'agent_not_found'
  | 'agent_ambiguous'
  | 'agent_disabled'
  | 'run_not_found'
  | 'run_failed'
  | 'run_cancelled'
  | 'review_missing'
  | 'no_reviews';

/**
 * The only error that crosses layers on purpose. The message is written for the model that
 * reads it: it says what went wrong and which tool or action to take next (never HTTP codes
 * or stack traces). The edge maps it to an `isError` tool result.
 */
export class ToolError extends Error {
  readonly code: ToolErrorCode;

  constructor(code: ToolErrorCode, message: string) {
    super(message);
    this.name = 'ToolError';
    this.code = code;
  }
}
