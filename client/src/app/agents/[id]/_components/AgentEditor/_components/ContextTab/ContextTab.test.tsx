import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { AgentContext, Agent, ContextIndex } from "@devdigest/shared";
import context from "@messages/en/context.json";
import { ApiError } from "@/lib/api";
import { createQueryClient } from "@/lib/providers";
import { useSetAgentSkills } from "@/lib/hooks/skills";

const api = { get: vi.fn(), put: vi.fn(), post: vi.fn() };
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  api: {
    get: (...a: unknown[]) => api.get(...a),
    put: (...a: unknown[]) => api.put(...a),
    post: (...a: unknown[]) => api.post(...a),
  },
}));
let activeRepo: string | null = "r1";
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => ({ repoId: activeRepo }) }));

import { ContextTab } from "./ContextTab";

const AGENT = { id: "ag1", name: "Security Reviewer" } as Agent;
const doc = (path: string, extra = {}) => ({ path, kind: path.startsWith("docs/") ? "docs" : "specs", size: 100, tokens: 50, used_by_agents: 0, ...extra });
const att = (path: string, order: number, extra = {}) => ({ path, order, status: "ok", tokens: 50, kind: "specs", ...extra });

let index: ContextIndex;
let ctx: AgentContext;

function SkillsSaver() {
  const save = useSetAgentSkills("ag1");
  return <button onClick={() => save.mutate([])}>save skills</button>;
}

const renderTab = (extra?: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ context }}>
      <QueryClientProvider client={createQueryClient()}>
        <ContextTab agent={AGENT} />
        {extra}
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );

const cb = (path: string) => screen.findByRole("checkbox", { name: new RegExp(path.replace(/[./]/g, "\\$&")) });

beforeEach(() => {
  activeRepo = "r1";
  index = {
    docs: [doc("specs/a.md"), doc("docs/b.md"), doc("docs/c.md"), doc("docs/huge.md", { tokens: null })],
    total_files: 4,
    total_tokens: 150,
    scanned_at: "2026-12-12T10:00:00Z",
    truncated: false,
    state: "ok",
  } as ContextIndex;
  ctx = {
    attached: [att("specs/a.md", 0)],
    inherited: [{ path: "docs/c.md", tokens: 50, status: "ok", via_skills: ["pr-quality-rubric"] }],
    total_tokens: 317,
  } as AgentContext;
  api.get.mockReset().mockImplementation(async (url: string) => {
    if (url.includes("/context/doc")) return { ...doc("specs/a.md"), content: "# Spec A heading" };
    if (url.startsWith("/agents/")) return ctx;
    return index;
  });
  api.post.mockReset().mockResolvedValue([]);
  api.put.mockReset().mockImplementation(async (_u: string, body: { paths: string[] }) => {
    ctx = { ...ctx, attached: body.paths.map((p, order) => att(p, order) as AgentContext["attached"][number]) };
    return ctx;
  });
});
afterEach(cleanup);

describe("Agent Context tab", () => {
  it("shows state, saves a toggle and a keyboard reorder without a Save button", async () => {
    renderTab();
    expect(await screen.findByText("1 of 4 attached")).toBeInTheDocument();
    expect(screen.getByText("≈ 317 tokens")).toBeInTheDocument();
    expect(screen.getByText(/Injected as an untrusted block/)).toBeInTheDocument();
    expect(screen.getByText("via pr-quality-rubric")).toBeInTheDocument();
    expect(await cb("docs/c.md")).toBeDisabled();
    expect(await cb("docs/huge.md")).toBeDisabled();
    expect(screen.getByText("too large")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^save/i })).not.toBeInTheDocument();

    fireEvent.click(await cb("docs/b.md"));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/agents/ag1/context", { repoId: "r1", paths: ["specs/a.md", "docs/b.md"] }));

    const handle = await screen.findByRole("button", { name: "Reorder docs/b.md" });
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    await waitFor(() => expect(api.put).toHaveBeenLastCalledWith("/agents/ag1/context", { repoId: "r1", paths: ["docs/b.md", "specs/a.md"] }));
    expect(screen.getByRole("button", { name: "Move specs/a.md up" })).toBeInTheDocument();
  });

  it("detaches a missing doc", async () => {
    ctx = { ...ctx, inherited: [], attached: [att("specs/a.md", 0), att("specs/gone.md", 1, { status: "missing", tokens: null })] } as AgentContext;
    renderTab();
    expect(await screen.findByText("missing")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Detach specs/gone.md" }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/agents/ag1/context", { repoId: "r1", paths: ["specs/a.md"] }));
  });

  it("filters with a Clear button and previews inline", async () => {
    renderTab();
    await cb("specs/a.md");
    fireEvent.change(screen.getByRole("textbox", { name: "Filter documents" }), { target: { value: "zzz" } });
    expect(screen.getByText("No docs match")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(await cb("specs/a.md")).toBeInTheDocument();

    const preview = screen.getByRole("button", { name: "Preview specs/a.md" });
    expect(preview).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(preview);
    expect(await screen.findByRole("heading", { name: "Spec A heading" })).toBeInTheDocument();
    expect(preview).toHaveAttribute("aria-expanded", "true");
  });

  it("rolls back a failed save, shows an alert and retries the same list", async () => {
    api.put.mockRejectedValueOnce(new ApiError("boom", 500));
    renderTab();
    const box = await cb("docs/b.md");
    fireEvent.click(box);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn’t save the attached docs");
    await waitFor(async () => expect(await cb("docs/b.md")).toHaveAttribute("aria-checked", "false"));
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect(api.put).toHaveBeenLastCalledWith("/agents/ag1/context", { repoId: "r1", paths: ["specs/a.md", "docs/b.md"] });
    await waitFor(async () => expect(await cb("docs/b.md")).toHaveAttribute("aria-checked", "true"));
  });

  it("re-queries on repo switch and after a Skills-tab save", async () => {
    const { rerender } = renderTab(<SkillsSaver />);
    await screen.findByText("1 of 4 attached");
    const agentGets = () => api.get.mock.calls.filter(([u]) => String(u).startsWith("/agents/ag1/context")).length;
    const before = agentGets();
    fireEvent.click(screen.getByRole("button", { name: "save skills" }));
    await waitFor(() => expect(agentGets()).toBe(before + 1));

    activeRepo = "r2";
    rerender(
      <NextIntlClientProvider locale="en" messages={{ context }}>
        <QueryClientProvider client={createQueryClient()}>
          <ContextTab agent={AGENT} />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );
    await waitFor(() => expect(api.get).toHaveBeenCalledWith("/agents/ag1/context?repoId=r2"));
    expect(api.get).toHaveBeenCalledWith("/repos/r2/context");
  });
});
