import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ContextIndex, Skill, SkillContext } from "@devdigest/shared";
import context from "@messages/en/context.json";
import { createQueryClient } from "@/lib/providers";

const api = { get: vi.fn(), put: vi.fn() };
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  api: { get: (...a: unknown[]) => api.get(...a), put: (...a: unknown[]) => api.put(...a) },
}));
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => ({ repoId: "r1" }) }));

import { ContextTab } from "./ContextTab";

const SKILL = { id: "s1", name: "pr-quality-rubric" } as Skill;
const doc = (path: string) => ({ path, kind: path.startsWith("docs/") ? "docs" : "specs", size: 1, tokens: 20, used_by_agents: 0 });

let ctx: SkillContext;

beforeEach(() => {
  ctx = { attached: [], total_tokens: 0, used_by_agents: 2 };
  const index = {
    docs: [doc("specs/a.md"), doc("docs/b.md")],
    total_files: 2,
    total_tokens: 40,
    scanned_at: "2026-12-12T10:00:00Z",
    truncated: false,
    state: "ok",
  } as ContextIndex;
  api.get.mockReset().mockImplementation(async (url: string) => (url.startsWith("/skills/") ? ctx : index));
  api.put.mockReset().mockImplementation(async (_u: string, body: { paths: string[] }) => {
    ctx = { ...ctx, attached: body.paths.map((path, order) => ({ path, order, status: "ok", tokens: 20, kind: "specs" })) } as SkillContext;
    return ctx;
  });
});
afterEach(cleanup);

describe("Skill Context tab", () => {
  it("saves via PUT /skills/:id/context and previews the serialized list", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ context }}>
        <QueryClientProvider client={createQueryClient()}>
          <ContextTab skill={SKILL} />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );
    expect(await screen.findByText("Project context to use — 0 attached")).toBeInTheDocument();
    expect(screen.getByText("Used by 2 agents")).toBeInTheDocument();
    expect(screen.getByText("Any agent using this skill inherits these documents.")).toBeInTheDocument();
    expect(document.querySelector("pre")?.textContent).toBe("## Project specifications");

    fireEvent.click(await screen.findByRole("checkbox", { name: /specs\/a\.md/ }));
    fireEvent.click(await screen.findByRole("checkbox", { name: /docs\/b\.md/ }));
    await waitFor(() => expect(api.put).toHaveBeenLastCalledWith("/skills/s1/context", { repoId: "r1", paths: ["specs/a.md", "docs/b.md"] }));
    await waitFor(() => expect(document.querySelector("pre")?.textContent).toBe("## Project specifications\n- specs/a.md\n- docs/b.md"));
    expect(screen.getByRole("button", { name: "Preview specs/a.md" })).toBeInTheDocument();
  });
});
