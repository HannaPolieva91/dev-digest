import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent } from "@devdigest/shared";
import messages from "@messages/en/agents.json";
import skillMessages from "@messages/en/skills.json";
import { ToastProvider } from "../../../../../lib/toast";

// Mock the data hooks so the editor renders without a network/query client.
vi.mock("../../../../../lib/hooks/agents", () => ({
  useUpdateAgent: () => ({ mutate: vi.fn(), isPending: false, isSuccess: false, data: undefined }),
  useProviderModels: () => ({ data: [{ id: "gpt-4.1", provider: "openai" }] }),
}));

vi.mock("@/lib/hooks/skills", () => ({
  useSkills: () => ({ data: [], isError: false }),
  useAgentSkills: () => ({ data: [], isError: false }),
  useSetAgentSkills: () => ({ mutate: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { AgentEditor } from "./AgentEditor";

afterEach(cleanup);

const AGENT: Agent = {
  id: "ag1",
  name: "Security Reviewer",
  description: "Flags secrets and injection",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "You are a security reviewer.",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 1,
};

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ agents: messages }}>
      <ToastProvider>{ui}</ToastProvider>
    </NextIntlClientProvider>,
  );
}

describe("A2 Agent Editor (smoke)", () => {
  it("renders the Config tab fields", () => {
    renderWithIntl(<AgentEditor agent={AGENT} tab="config" onTab={() => {}} />);
    expect(screen.getByText("Config")).toBeInTheDocument();
    expect(screen.getByText("Configuration")).toBeInTheDocument();
    expect(screen.getByText("Save agent")).toBeInTheDocument();
  });

  it("keeps unsaved Config edits across a visit to the Skills tab", () => {
    const ui = (tab: string) => (
      <NextIntlClientProvider locale="en" messages={{ agents: messages, skills: skillMessages }}>
        <ToastProvider>
          <AgentEditor agent={AGENT} tab={tab} onTab={() => {}} />
        </ToastProvider>
      </NextIntlClientProvider>
    );
    const { rerender } = render(ui("config"));
    fireEvent.change(screen.getByDisplayValue("You are a security reviewer."), { target: { value: "Edited prompt" } });
    rerender(ui("skills"));
    expect(screen.getByText("0 of 0 enabled")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Edited prompt")).not.toBeVisible();
    rerender(ui("config"));
    expect(screen.getByDisplayValue("Edited prompt")).toBeVisible();
    expect(screen.queryByText("0 of 0 enabled")).not.toBeInTheDocument();
  });
});
