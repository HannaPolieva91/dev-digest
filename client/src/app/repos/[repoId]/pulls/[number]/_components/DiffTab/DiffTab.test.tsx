import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { FindingRecord, PrFile, ReviewRecord, SmartDiffResponse } from "@devdigest/shared";
import prReview from "@messages/en/prReview.json";
import shell from "@messages/en/shell.json";

const get = vi.fn();
const post = vi.fn();
vi.mock("@/lib/api", () => ({
  API_BASE: "http://api.test",
  api: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) },
}));
vi.mock("@/lib/toast", () => ({ notify: { error: vi.fn() } }));

import { DiffTab } from "./DiffTab";

const PATCH = "@@ -1,2 +1,3 @@\n const a = 1;\n const b = 2;\n+const c = 3;";
const FILES: PrFile[] = [
  { path: "pnpm-lock.yaml", additions: 1, deletions: 0, patch: null },
  { path: "README.md", additions: 1, deletions: 0, patch: null },
  { path: "src/a.ts", additions: 1, deletions: 0, patch: PATCH },
  { path: "src/a.test.ts", additions: 1, deletions: 0, patch: null },
  { path: "vitest.config.ts", additions: 1, deletions: 0, patch: null },
];
const PATHS = FILES.map((f) => f.path);

const entry = (path: string) => ({ path, additions: 1, deletions: 0, finding_lines: [] });
const SMART: SmartDiffResponse = {
  groups: [
    { role: "core", files: [entry("src/a.ts"), entry("vitest.config.ts")] },
    { role: "tests", files: [entry("src/a.test.ts")] },
    { role: "wiring", files: [] },
    { role: "docs", files: [entry("README.md")] },
    { role: "boilerplate", files: [entry("pnpm-lock.yaml")] },
  ],
  split_suggestion: { too_big: false, total_lines: 5, proposed_splits: [] },
};

function finding(over: Partial<FindingRecord> = {}): FindingRecord {
  return {
    id: "f1",
    severity: "CRITICAL",
    category: "security",
    title: "Leaked secret",
    file: "src/a.ts",
    start_line: 3,
    end_line: 3,
    rationale: "because",
    suggestion: null,
    confidence: 0.9,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
    ...over,
  };
}

function reviewWith(findings: FindingRecord[]): ReviewRecord[] {
  return [
    {
      id: "r1",
      pr_id: "pr-1",
      agent_id: "agent-a",
      run_id: null,
      kind: "review",
      verdict: null,
      summary: null,
      score: null,
      model: null,
      created_at: "2026-12-01T10:00:00Z",
      findings,
    },
  ];
}

let reviews: ReviewRecord[];
let smart: SmartDiffResponse | Error;

beforeEach(() => {
  reviews = reviewWith([finding()]);
  smart = SMART;
  get.mockImplementation(async (url: string) => {
    if (url.endsWith("/comments")) return [];
    if (url.endsWith("/runs/active")) return [];
    if (url.endsWith("/reviews")) return reviews;
    if (url.endsWith("/smart-diff")) {
      if (smart instanceof Error) throw smart;
      return smart;
    }
    throw new Error(`unmocked GET ${url}`);
  });
  post.mockResolvedValue({ finding: {} });
});

afterEach(() => {
  cleanup();
  get.mockReset();
  post.mockReset();
});

function renderTab(props: Partial<React.ComponentProps<typeof DiffTab>> = {}, files: PrFile[] = FILES) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ prReview, shell }}>
        <DiffTab prId="pr-1" filesCount={files.length} files={files} canComment {...props} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const renderedPaths = (container: HTMLElement) =>
  Array.from(container.querySelectorAll("span.mono"))
    .map((el) => el.textContent ?? "")
    .filter((text) => PATHS.includes(text));

describe("DiffTab (Smart Diff)", () => {
  it("groups files by role with counts, collapsed docs/boilerplate, counter and finding comment", async () => {
    renderTab();
    const core = await screen.findByRole("button", { name: /Core/ });
    const headers = screen
      .getAllByRole("button", { name: /(Core|Tests|Wiring|Docs|Boilerplate)\b.*files$/ })
      .map((b) => b.textContent);
    expect(headers).toHaveLength(5);
    expect(headers[0]).toContain("Core");
    expect(headers[1]).toContain("Tests");
    expect(headers[2]).toContain("Wiring");
    expect(headers[3]).toContain("Docs");
    expect(headers[4]).toContain("Boilerplate");
    expect(within(core).getByText("2 files")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Wiring/ })).toHaveTextContent("0 files");
    expect(screen.getByRole("button", { name: /Wiring/ })).toBeDisabled();

    expect(screen.queryByText("pnpm-lock.yaml")).not.toBeInTheDocument();
    expect(screen.queryByText("README.md")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Boilerplate/ }));
    expect(screen.getByText("pnpm-lock.yaml")).toBeInTheDocument();

    expect(within(core).getByRole("img", { name: "1 file with findings" })).toBeInTheDocument();
    expect(await screen.findByText("Leaked secret")).toBeInTheDocument();
    expect(screen.queryByText("Review not run yet")).not.toBeInTheDocument();
  });

  it("toggles Original order and restores the groups", async () => {
    const { container } = renderTab();
    await screen.findByRole("button", { name: /Core/ });
    expect(renderedPaths(container)).toEqual(["src/a.ts", "vitest.config.ts", "src/a.test.ts"]);
    expect(screen.getByText("Smart Diff · grouped by role")).toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: "Original order" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(renderedPaths(container)).toEqual(PATHS);
    expect(screen.queryByRole("button", { name: /Core/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Smart Diff · grouped by role")).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(await screen.findByRole("button", { name: /Core/ })).toBeInTheDocument();
    expect(screen.getByText("Smart Diff · grouped by role")).toBeInTheDocument();
    expect(renderedPaths(container)).toEqual(["src/a.ts", "vitest.config.ts", "src/a.test.ts"]);
  });

  it("shows 'Review not run yet' and no group counter before the first review", async () => {
    reviews = [];
    renderTab();
    await screen.findByRole("button", { name: /Core/ });
    expect(await screen.findByText("Review not run yet")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /with findings/ })).not.toBeInTheDocument();
  });

  it("dismissing a finding refreshes the counter, keeps the dismissed comment, and Hide comments hides it", async () => {
    renderTab();
    const core = await screen.findByRole("button", { name: /Core/ });
    await screen.findByText("Leaked secret");
    expect(within(core).getByRole("img", { name: "1 file with findings" })).toBeInTheDocument();

    reviews = reviewWith([finding({ dismissed_at: "2026-12-02T00:00:00Z" })]);
    fireEvent.click(screen.getByText("Dismiss"));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/findings/f1/dismiss", undefined));

    await waitFor(() =>
      expect(within(core).queryByRole("img", { name: /with findings/ })).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Leaked secret")).toBeInTheDocument();
    expect(screen.getByText("dismissed")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Hide comments (1)" }));
    expect(screen.queryByText("Leaked secret")).not.toBeInTheDocument();
  });

  it("falls back to GitHub order and says so when Smart Diff is unavailable", async () => {
    smart = new Error("boom");
    const { container } = renderTab();
    expect(await screen.findByText("Smart Diff is unavailable — showing GitHub order.")).toBeInTheDocument();
    expect(screen.queryByText("Smart Diff · grouped by role")).not.toBeInTheDocument();
    expect(renderedPaths(container)).toEqual(PATHS);
    expect(screen.getByRole("button", { name: "Original order" })).toBeDisabled();
  });
});

describe("DiffTab (deep link focus)", () => {
  const GUIDE_PATCH = "@@ -1,2 +1,3 @@\n # Guide\n intro\n+guide line 3";
  const GUIDE: PrFile = { path: "docs/guide.md", additions: 1, deletions: 0, patch: GUIDE_PATCH };
  const withGuide = [...FILES, GUIDE];
  const scrolled: Element[] = [];

  beforeEach(() => {
    scrolled.length = 0;
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    smart = {
      ...SMART,
      groups: SMART.groups.map((g) => (g.role === "docs" ? { ...g, files: [...g.files, entry("docs/guide.md")] } : g)),
    };
  });

  it("opens a collapsed group and scrolls to the focused line", async () => {
    renderTab({ focusFile: "docs/guide.md", focusLine: "3" }, withGuide);
    const docs = await screen.findByRole("button", { name: /Docs/ });
    expect(docs).toHaveAttribute("aria-expanded", "true");
    const code = await screen.findByText("guide line 3");
    await waitFor(() => expect(scrolled.some((el) => el.textContent?.includes("guide line 3"))).toBe(true));
    expect(code).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("notes a file that is not in the diff and force-opens nothing", async () => {
    renderTab({ focusFile: "nope/missing.ts", focusLine: "3" }, withGuide);
    expect(await screen.findByText(/File not in this PR's diff/)).toBeInTheDocument();
    expect(screen.getByText("nope/missing.ts")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Docs/ })).toHaveAttribute("aria-expanded", "false");
    expect(scrolled).toHaveLength(0);
  });

  it("notes a line outside the hunks and scrolls to the file header", async () => {
    renderTab({ focusFile: "docs/guide.md", focusLine: "999" }, withGuide);
    expect(await screen.findByText("Line 999 is outside the changed hunks.")).toBeInTheDocument();
    await waitFor(() => expect(scrolled.some((el) => el.textContent?.includes("docs/guide.md"))).toBe(true));
  });

  it("treats an invalid line as no line: header scrolled, no note", async () => {
    renderTab({ focusFile: "docs/guide.md", focusLine: "abc" }, withGuide);
    await screen.findByText("guide line 3");
    await waitFor(() => expect(scrolled.length).toBeGreaterThan(0));
    expect(scrolled[0]!.textContent).toContain("docs/guide.md");
    expect(screen.queryByText(/outside the changed hunks/)).toBeNull();
  });
});
