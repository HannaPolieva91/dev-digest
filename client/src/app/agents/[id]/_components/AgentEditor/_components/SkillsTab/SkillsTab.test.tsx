import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent, AgentSkillLink, Skill } from "@devdigest/shared";
import agents from "@messages/en/agents.json";
import skills from "@messages/en/skills.json";

const mutate = vi.fn();
let skillList: Skill[] = [];
let links: AgentSkillLink[] = [];

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/hooks/skills", () => ({
  useSkills: () => ({ data: skillList, isError: false }),
  useAgentSkills: () => ({ data: links, isError: false }),
  useSetAgentSkills: () => ({ mutate }),
}));

import { SkillsTab } from "./SkillsTab";

const sk = (id: string, name: string, extra: Partial<Skill> = {}): Skill => ({
  id,
  name,
  description: `d ${name}`,
  type: "rubric",
  source: "manual",
  body: "b",
  enabled: true,
  version: 1,
  evidence_files: null,
  ...extra,
});

const AGENT = { id: "ag1", name: "Security Reviewer" } as Agent;

function renderTab() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ agents, skills }}>
      <SkillsTab agent={AGENT} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  mutate.mockReset();
  skillList = [sk("a", "pr-quality-rubric"), sk("b", "no-then-chains"), sk("c", "secret-leakage-gate", { enabled: false })];
  links = [
    { agent_id: "ag1", skill_id: "c", order: 0, enabled: true },
    { agent_id: "ag1", skill_id: "a", order: 1, enabled: false },
  ];
});
afterEach(cleanup);

describe("Agent editor — Skills tab", () => {
  it("lists every skill in saved order with the enabled count", () => {
    renderTab();
    expect(screen.getByText("1 of 3 enabled")).toBeInTheDocument();
    const names = screen.getAllByRole("checkbox").map((c) => c.closest("label")!.textContent);
    expect(names).toEqual(["secret-leakage-gate", "pr-quality-rubric", "no-then-chains"]);
    // checked here but disabled on the Skills page → flagged as not prompted
    expect(screen.getByText(/disabled on the Skills page/)).toBeInTheDocument();
  });

  it("checking a skill saves the full ordered list with flags", () => {
    renderTab();
    fireEvent.click(screen.getByRole("checkbox", { name: "no-then-chains" }));
    expect(mutate).toHaveBeenCalledWith([
      { skill_id: "c", enabled: true },
      { skill_id: "a", enabled: false },
      { skill_id: "b", enabled: true },
    ]);
  });

  it("moving a skill up reorders it; filtering hides reorder controls", () => {
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: "Move pr-quality-rubric up" }));
    expect(mutate).toHaveBeenCalledWith([
      { skill_id: "a", enabled: false },
      { skill_id: "c", enabled: true },
      { skill_id: "b", enabled: false },
    ]);
    fireEvent.change(screen.getByRole("textbox", { name: "Filter skills…" }), { target: { value: "then" } });
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Move/ })).not.toBeInTheDocument();
  });
});
