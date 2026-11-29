/** Saving or restoring a skill must refresh every view of it (list, detail, versions, prompt block). */
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const saved = { id: "sk1", name: "n", version: 2 };
vi.mock("../api", () => ({
  api: {
    get: vi.fn(),
    put: vi.fn().mockImplementation(() => Promise.resolve(saved)),
    post: vi.fn().mockImplementation(() => Promise.resolve(saved)),
  },
}));

import { api } from "../api";
import { useRestoreSkillVersion, useSetAgentSkills, useUpdateSkill } from "./skills";

let qc: QueryClient;
let spy: { mock: { calls: unknown[][] } };
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={qc}>{children}</QueryClientProvider>
);
const keys = () => spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
const SKILL_KEYS = [["skills"], ["skill", "sk1"], ["skill-versions", "sk1"], ["skill-prompt-block", "sk1"]];

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  spy = vi.spyOn(qc, "invalidateQueries");
});

describe("skills hooks", () => {
  it("useUpdateSkill sends version_note, primes the detail cache and invalidates every skill view", async () => {
    const { result } = renderHook(() => useUpdateSkill(), { wrapper });
    act(() => result.current.mutate({ id: "sk1", patch: { body: "# b", version_note: "why" } }));
    await waitFor(() => expect(keys()).toEqual(expect.arrayContaining(SKILL_KEYS)));
    expect(api.put).toHaveBeenCalledWith("/skills/sk1", { body: "# b", version_note: "why" });
    expect(qc.getQueryData(["skill", "sk1"])).toEqual(saved);
  });

  it("useRestoreSkillVersion posts to the restore route and invalidates every skill view", async () => {
    const { result } = renderHook(() => useRestoreSkillVersion("sk1"), { wrapper });
    act(() => result.current.mutate(2));
    await waitFor(() => expect(keys()).toEqual(expect.arrayContaining(SKILL_KEYS)));
    expect(api.post).toHaveBeenCalledWith("/skills/sk1/versions/2/restore");
  });

  it("changing an agent's links refreshes the list's agent counts", async () => {
    const { result } = renderHook(() => useSetAgentSkills("ag1"), { wrapper });
    act(() => result.current.mutate([{ skill_id: "sk1", enabled: true }]));
    await waitFor(() => expect(keys()).toContainEqual(["skills-stats"]));
  });
});

describe("useSetAgentSkills — rapid saves", () => {
  type Call = { url: string; resolve: () => void; reject: () => void };
  const list = (...ids: string[]) => ids.map((skill_id) => ({ skill_id, enabled: true }));
  const cached = (agent: string) =>
    (qc.getQueryData(["agent-skills", agent]) as { skill_id: string }[] | undefined)?.map((l) => l.skill_id);
  let calls: Call[];

  beforeEach(() => {
    calls = [];
    vi.mocked(api.post).mockImplementation(
      (url: string) =>
        new Promise((resolve, reject) => {
          calls.push({ url, resolve: () => resolve([] as never), reject: () => reject(new Error("boom")) });
        }),
    );
  });

  const setup = () =>
    renderHook(({ agent }) => useSetAgentSkills(agent), { wrapper, initialProps: { agent: "ag1" } });
  const refetches = () => keys().filter((k) => k[0] === "agent-skills").length;

  it("sends one save at a time and refetches only after the last", async () => {
    const { result } = setup();
    act(() => result.current.mutate(list("a")));
    act(() => result.current.mutate(list("a", "b")));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(cached("ag1")).toEqual(["a", "b"]); // the newest choice is on screen at once
    await act(async () => calls[0]!.resolve());
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(refetches()).toBe(0);
    await act(async () => calls[1]!.resolve());
    await waitFor(() => expect(refetches()).toBe(1));
  });

  it("a failed earlier save doesn't roll back over a newer one; a failed last save does", async () => {
    qc.setQueryData(["agent-skills", "ag1"], []);
    const { result } = setup();
    act(() => result.current.mutate(list("a")));
    act(() => result.current.mutate(list("a", "b")));
    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => calls[0]!.reject());
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(cached("ag1")).toEqual(["a", "b"]);
    await act(async () => calls[1]!.reject());
    await waitFor(() => expect(cached("ag1")).toEqual(["a"])); // back to what preceded the last save
  });

  it("a save queued before switching agents still goes to its own agent", async () => {
    const { result, rerender } = setup();
    act(() => result.current.mutate(list("a")));
    act(() => result.current.mutate(list("a", "b")));
    await waitFor(() => expect(calls).toHaveLength(1));
    rerender({ agent: "ag2" });
    await act(async () => calls[0]!.resolve());
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]!.url).toBe("/agents/ag1/skills");
    await act(async () => calls[1]!.resolve());
  });
});
