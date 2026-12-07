import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import blast from "@messages/en/blast.json";
import type { BlastRadiusResponse } from "@/lib/hooks";

/* T5 (docs/plans/2026-12-05-blast-radius.md): Blast radius card states.
   Only the API boundary is mocked; ApiError stays real so the 404 branch is exercised.
   Expected strings come from messages/en/blast.json and plan §5.6 / T4 "UI behaviour". */

const get = vi.fn();
const post = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) },
  };
});

import { ApiError } from "@/lib/api";
import { BlastRadiusCard } from "./BlastRadiusCard";

const PR_ID = "11111111-1111-4111-8111-111111111111";
const REPO_ID = "22222222-2222-4222-8222-222222222222";

function response(over: Partial<BlastRadiusResponse> = {}): BlastRadiusResponse {
  return {
    pr_id: PR_ID,
    repo_id: REPO_ID,
    repo_full_name: "acme/payments-api",
    sha: "abc123",
    changed_symbols: [
      { name: "rateLimit", file: "src/middleware/ratelimit.ts", kind: "function" },
      { name: "loadConfig", file: "src/config.ts", kind: "function" },
      { name: "getUser", file: "src/api/users.ts", kind: "function" },
    ],
    downstream: [
      {
        symbol: "rateLimit",
        callers: [
          { name: "handleWebhook", file: "src/api/public/webhooks.ts", line: 12 },
          { name: "runCleanup", file: "src/jobs/cleanup.ts", line: 7 },
        ],
        endpoints_affected: ["POST /webhooks"],
        crons_affected: ["cleanup-nightly"],
      },
      {
        symbol: "loadConfig",
        callers: [{ name: "boot", file: "src/server.ts", line: 3 }],
        endpoints_affected: ["GET /health"],
        crons_affected: [],
      },
    ],
    summary: "3 changed symbol(s) reach 3 caller(s) in 3 file(s); 2 endpoint(s) and 1 cron job(s) affected.",
    stats: { changed_files: 4, symbols: 3, callers: 3, endpoints: 2, crons: 1 },
    degraded: false,
    reason: null,
    ...over,
  };
}

const EMPTY_STATS = { changed_files: 4, symbols: 0, callers: 0, endpoints: 0, crons: 0 };

let blastBody: BlastRadiusResponse | Error;

beforeEach(() => {
  blastBody = response();
  get.mockImplementation(async (url: string) => {
    if (url === `/pulls/${PR_ID}/blast`) {
      if (blastBody instanceof Error) throw blastBody;
      return blastBody;
    }
    throw new Error(`unmocked GET ${url}`);
  });
  post.mockResolvedValue({ status: "queued" });
});

afterEach(() => {
  cleanup();
  get.mockReset();
  post.mockReset();
});

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ blast }}>
        <BlastRadiusCard prId={PR_ID} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("BlastRadiusCard", () => {
  it("summary: shows the four counts, per-symbol caller links to GitHub, endpoint and cron chips, no degraded UI", async () => {
    renderCard();

    expect(await screen.findByText("rateLimit")).toBeInTheDocument();
    expect(screen.getByText("Blast radius")).toBeInTheDocument();
    // Summary row: symbols / callers / endpoints / crons, in that order.
    const terms = screen.getAllByRole("term").map((el) => el.textContent);
    const values = screen.getAllByRole("definition").map((el) => el.textContent);
    expect(terms).toEqual(["symbols", "callers", "endpoints", "cron/jobs"]);
    expect(values).toEqual(["3", "3", "2", "1"]);

    // Each changed symbol with callers is listed with its caller count.
    expect(screen.getByText("2 callers")).toBeInTheDocument();
    expect(screen.getByText("loadConfig")).toBeInTheDocument();
    expect(screen.getByText("1 callers")).toBeInTheDocument();

    // Callers are file:line links pinned to the sha.
    const webhook = screen.getByRole("link", { name: "Open src/api/public/webhooks.ts line 12 on GitHub" });
    expect(webhook).toHaveAttribute(
      "href",
      "https://github.com/acme/payments-api/blob/abc123/src/api/public/webhooks.ts#L12",
    );
    expect(webhook).toHaveTextContent("src/api/public/webhooks.ts:12");
    expect(webhook).toHaveAttribute("target", "_blank");
    expect(webhook).toHaveAttribute("rel", expect.stringContaining("noopener"));
    expect(webhook).toHaveAttribute("rel", expect.stringContaining("noreferrer"));
    expect(screen.getByRole("link", { name: "Open src/jobs/cleanup.ts line 7 on GitHub" })).toHaveAttribute(
      "href",
      "https://github.com/acme/payments-api/blob/abc123/src/jobs/cleanup.ts#L7",
    );
    expect(screen.getByRole("link", { name: "Open src/server.ts line 3 on GitHub" })).toHaveAttribute(
      "href",
      "https://github.com/acme/payments-api/blob/abc123/src/server.ts#L3",
    );
    expect(screen.getAllByRole("link")).toHaveLength(3);

    // Endpoints under their symbol, crons separately (chips are Badges, queried by text).
    expect(screen.getByText("POST /webhooks")).toBeInTheDocument();
    expect(screen.getByText("GET /health")).toBeInTheDocument();
    expect(screen.getByText("cleanup-nightly")).toBeInTheDocument();
    expect(screen.getAllByText("Cron jobs")).toHaveLength(1); // only rateLimit has crons

    expect(screen.queryByText("Partial results")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resync index" })).not.toBeInTheDocument();
    expect(get).toHaveBeenCalledWith(`/pulls/${PR_ID}/blast`);
  });

  it("empty: symbols without callers show the no-downstream text with the count; no symbols shows noSymbols", async () => {
    blastBody = response({
      downstream: [],
      stats: { changed_files: 4, symbols: 3, callers: 0, endpoints: 0, crons: 0 },
      summary: "3 changed symbol(s), no downstream callers found.",
    });
    renderCard();
    expect(await screen.findByText("3 changed symbol(s), no downstream callers found.")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    cleanup();

    blastBody = response({ changed_symbols: [], downstream: [], stats: EMPTY_STATS, summary: "x" });
    renderCard();
    expect(await screen.findByText("No indexed symbols in the changed files.")).toBeInTheDocument();
    expect(screen.queryByText(/no downstream callers found/)).not.toBeInTheDocument();
  });

  it("degraded: badge and reason text are shown, Resync posts to /repos/:id/resync and confirms", async () => {
    blastBody = response({ degraded: true, reason: "no_data", changed_symbols: [], downstream: [], stats: EMPTY_STATS });
    renderCard();

    expect(await screen.findByText("Partial results")).toBeInTheDocument();
    expect(
      screen.getByText("The repo is not indexed yet; results come from a text-search fallback."),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Resync index" }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0]![0]).toBe(`/repos/${REPO_ID}/resync`);
    expect(
      await screen.findByText("Resync started. Results update after the index is rebuilt."),
    ).toBeInTheDocument();
  });

  it("flag_off: degraded badge and flag reason, but no Resync button", async () => {
    blastBody = response({ degraded: true, reason: "flag_off", changed_symbols: [], downstream: [], stats: EMPTY_STATS });
    renderCard();

    expect(await screen.findByText("Partial results")).toBeInTheDocument();
    expect(screen.getByText("Repo intelligence is turned off (REPO_INTEL_ENABLED=false).")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resync index" })).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it("404: renders nothing", async () => {
    blastBody = new ApiError("Pull request not found", 404, "not_found");
    const { container } = renderCard();

    await waitFor(() => expect(get).toHaveBeenCalledWith(`/pulls/${PR_ID}/blast`));
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(screen.queryByText("Blast radius could not be loaded.")).not.toBeInTheDocument();
  });

  it("other errors: shows the error text and Retry refetches", async () => {
    // The hook may retry a non-404 error with React Query's backoff; drive the clock instead of waiting.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      blastBody = new ApiError("boom", 500, "internal");
      renderCard();
      await vi.advanceTimersByTimeAsync(10_000);

      expect(await screen.findByText("Blast radius could not be loaded.")).toBeInTheDocument();
      expect(screen.queryByText("rateLimit")).not.toBeInTheDocument();
      blastBody = response();
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      expect(await screen.findByText("rateLimit")).toBeInTheDocument();
      expect(screen.queryByText("Blast radius could not be loaded.")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
