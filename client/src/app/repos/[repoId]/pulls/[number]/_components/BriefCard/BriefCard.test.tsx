import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import brief from "@messages/en/brief.json";
import type { PrBriefResponse } from "@devdigest/shared";

/* Only the API boundary is mocked; ApiError stays real. Strings come from messages/en/brief.json. */

const get = vi.fn();
const post = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) } };
});

import { ApiError } from "@/lib/api";
import { BriefCard } from "./BriefCard";
import { focusHref } from "./helpers";

const PR_ID = "11111111-1111-4111-8111-111111111111";

function makeBrief(over: Partial<PrBriefResponse> = {}): PrBriefResponse {
  return {
    summary: "Adds rate limiting to public webhooks.",
    intent: { intent: "Protect webhooks from abuse" } as PrBriefResponse["intent"],
    blast: { changed_symbols: [], downstream: [], summary: "3 symbols reach 3 callers." },
    risks: {
      risks: [
        {
          kind: "security",
          title: "Bypass via header",
          explanation: "A forged header skips the limiter.",
          severity: "high",
          file_refs: ["src/middleware/ratelimit.ts"],
        },
      ],
    },
    review_focus: [
      { file: "src/middleware/ratelimit.ts", line: 12, reason: "Core limiter logic" },
      { file: "src/config.ts", line: 3, reason: "New defaults" },
    ],
    head_sha: "abc",
    generated_at: "2026-12-12T10:00:00+00:00",
    missing_inputs: ["specs"],
    stale: false,
    ...over,
  } as PrBriefResponse;
}

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  const view = render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ brief }}>
        <BriefCard prId={PR_ID} repoId="r1" prNumber={482} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { ...view, qc };
}

beforeEach(() => {
  get.mockReset();
  post.mockReset();
});
afterEach(cleanup);

describe("BriefCard", () => {
  it("generates a brief from the empty state and renders every block", async () => {
    get.mockResolvedValue(null);
    let resolve!: (v: PrBriefResponse) => void;
    post.mockReturnValue(new Promise<PrBriefResponse>((r) => (resolve = r)));
    renderCard();

    const button = await screen.findByRole("button", { name: "Generate brief" });
    expect(screen.queryByText("Summary")).toBeNull();
    fireEvent.click(button);

    await waitFor(() => expect(post).toHaveBeenCalledWith(`/pulls/${PR_ID}/brief`));
    expect(screen.getByRole("button", { name: "Generate brief" })).toBeDisabled();

    resolve(makeBrief());
    expect(await screen.findByText("Adds rate limiting to public webhooks.")).toBeInTheDocument();
    expect(screen.getByText("Risk areas")).toBeInTheDocument();
    expect(screen.getByText("Bypass via header")).toBeInTheDocument();
    expect(screen.getByText("High")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "src/middleware/ratelimit.ts" })).toHaveAttribute(
      "href",
      focusHref("r1", 482, "src/middleware/ratelimit.ts"),
    );
    const focus = screen.getAllByRole("listitem").filter((li) => li.textContent?.includes("Core limiter logic"));
    expect(focus).toHaveLength(1);
    const link = screen.getByRole("link", { name: "src/middleware/ratelimit.ts:12" });
    expect(link).toHaveAttribute("href", focusHref("r1", 482, "src/middleware/ratelimit.ts", 12));
    expect(screen.getByText("Protect webhooks from abuse")).toBeInTheDocument();
    expect(screen.getByText("3 symbols reach 3 callers.")).toBeInTheDocument();
    expect(screen.getByText(/Generated without:/)).toHaveTextContent("specs");
    const order = screen.getAllByText(/^src\/(middleware\/ratelimit|config)\.ts:\d+$/).map((e) => e.textContent);
    expect(order).toEqual(["src/middleware/ratelimit.ts:12", "src/config.ts:3"]);
  });

  it("shows a stale brief, expands a risk, keeps the old brief when refresh fails", async () => {
    get.mockResolvedValue(makeBrief({ stale: true }));
    post.mockRejectedValue(new ApiError("Brief generation failed.", 502, "brief_generation_failed"));
    renderCard();

    expect(await screen.findByText("Stale")).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();

    const risk = screen.getByRole("button", { name: /Bypass via header/ });
    expect(risk).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(risk);
    expect(risk).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("A forged header skips the limiter.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Refresh brief" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't generate the brief. Try again.");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.getByText("Adds rate limiting to public webhooks.")).toBeInTheDocument();
  });

  it("handles empty lists and a model-not-configured error", async () => {
    get.mockResolvedValue(makeBrief({ risks: { risks: [] }, review_focus: [], missing_inputs: [] }));
    post.mockRejectedValue(
      new ApiError("x", 409, "brief_model_not_configured", { feature: "risk_brief", provider: "openai", key: "OPENAI_API_KEY" }),
    );
    renderCard();

    expect(await screen.findByText("No notable risks flagged.")).toBeInTheDocument();
    expect(screen.getByText("No review focus suggested.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Refresh brief" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("OPENAI_API_KEY");
  });

  it("keeps the shown brief when a background refetch fails, and shows the load error only without a brief", async () => {
    get.mockResolvedValueOnce(makeBrief());
    const { qc } = renderCard();
    expect(await screen.findByText("Adds rate limiting to public webhooks.")).toBeInTheDocument();

    get.mockRejectedValue(new ApiError("boom", 500, "internal_error"));
    await qc.refetchQueries();
    await waitFor(() => expect(get.mock.calls.length).toBeGreaterThanOrEqual(2)); // the hook retries once itself
    expect(screen.getByText("Adds rate limiting to public webhooks.")).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load the brief.")).toBeNull();

    cleanup();
    get.mockReset();
    get.mockRejectedValue(new ApiError("boom", 500, "internal_error"));
    renderCard();
    expect(await screen.findByText("Couldn't load the brief.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});
