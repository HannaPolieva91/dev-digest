import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ContextDoc, ContextIndex } from "@devdigest/shared";
import context from "@messages/en/context.json";
import { createQueryClient } from "@/lib/providers";

const api = { get: vi.fn() };
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  api: { get: (...a: unknown[]) => api.get(...a) },
}));
vi.mock("next/navigation", () => ({ useParams: () => ({ repoId: "r1" }) }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/lib/repo-context", () => ({ useRepoNotFound: () => false }));
vi.mock("@/components/repo-not-found", () => ({ RepoNotFound: () => <p>No such repo</p> }));

import ProjectContextPage from "./page";

const doc = (path: string, extra: Partial<ContextDoc> = {}): ContextDoc => ({
  path,
  kind: "specs",
  size: 100,
  tokens: 120,
  used_by_agents: 0,
  ...extra,
});

let index: ContextIndex;
const docText = "# Payments spec\n\nBody text";

const renderPage = () =>
  render(
    <NextIntlClientProvider locale="en" messages={{ context }}>
      <QueryClientProvider client={createQueryClient()}>
        <ProjectContextPage />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  index = {
    docs: [
      doc("specs/payments.md", { used_by_agents: 2 }),
      doc("docs/api/guide.md", { kind: "docs", used_by_agents: 1 }),
      doc("docs/huge.md", { kind: "docs", tokens: null, size: 400_000 }),
    ],
    total_files: 3,
    total_tokens: 240,
    scanned_at: new Date(Date.now() - 5 * 60_000).toISOString(),
    truncated: false,
    state: "ok",
  };
  api.get.mockReset().mockImplementation(async (url: string) =>
    url.includes("/context/doc") ? { ...index.docs[0], content: docText } : index,
  );
});
afterEach(cleanup);

describe("/repos/:repoId/context", () => {
  it("lists docs, previews one read-only, shows usage and the footer", async () => {
    renderPage();

    const item = await screen.findByRole("button", { name: "specs/payments.md" });
    expect(item).toHaveTextContent("specs");
    expect(item).toHaveTextContent("payments.md");
    expect(screen.getByRole("button", { name: "docs/api/guide.md" })).toHaveTextContent("docs/api");

    fireEvent.click(item);
    expect(await screen.findByRole("heading", { name: "Payments spec" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByText("Used by 2 agents")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "docs/api/guide.md" }));
    expect(screen.getByText("Used by 1 agent")).toBeInTheDocument();

    expect(screen.getByText("Indexed: 3 files · 240 tokens total")).toBeInTheDocument();
    const time = screen.getByText(/ago/);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    fireEvent.focus(time);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(/\d{4}/);
  });

  it("refreshes with a second GET", async () => {
    renderPage();
    await screen.findByRole("button", { name: "specs/payments.md" });
    const calls = api.get.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(api.get.mock.calls.length).toBe(calls + 1));
  });

  it("shows too-large text without requesting the doc", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "docs/huge.md" }));
    expect(screen.getByText(/larger than 256 KB/)).toBeInTheDocument();
    expect(api.get.mock.calls.some(([url]) => String(url).includes("/context/doc"))).toBe(false);
  });

  it("explains the empty, not-cloned and truncated states", async () => {
    index = { ...index, docs: [], total_files: 0, total_tokens: 0 };
    const { unmount } = renderPage();
    expect(await screen.findByText(/specs, docs, insights, \.devdigest\/specs/)).toBeInTheDocument();
    unmount();

    index = { ...index, state: "not_cloned" };
    const second = renderPage();
    expect(await screen.findByText("This repo has no local clone")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Pull Requests/ })).toHaveAttribute("href", "/repos/r1/pulls");
    second.unmount();

    index = { ...index, state: "ok", docs: [doc("specs/a.md")], total_files: 500, truncated: true };
    renderPage();
    expect(await screen.findByText(/Showing the first 1 file only/)).toBeInTheDocument();
  });
});
