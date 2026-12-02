import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Skill } from "@devdigest/shared";
import skills from "@messages/en/skills.json";
import { SkillCard } from "./SkillCard";

afterEach(cleanup);

const SKILL: Skill = {
  id: "sk1",
  name: "phantom-api-gate",
  description: "Detects imports of functions that do not exist.",
  type: "security",
  source: "imported_file",
  body: "b",
  enabled: false,
  version: 1,
  evidence_files: null,
};

function renderCard(props: Partial<React.ComponentProps<typeof SkillCard>> = {}) {
  const onSelect = vi.fn();
  const onToggle = vi.fn();
  const onDelete = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={{ skills }}>
      <SkillCard skill={SKILL} agents={3} active={false} onSelect={onSelect} onToggle={onToggle} onDelete={onDelete} {...props} />
    </NextIntlClientProvider>,
  );
  return { onSelect, onToggle, onDelete };
}

describe("SkillCard", () => {
  it("shows name, description, type, source, version and the agents count; disabled is dimmed", () => {
    renderCard();
    expect(screen.getByText("phantom-api-gate")).toHaveStyle({ color: "var(--text-muted)" });
    expect(screen.getByText(/Detects imports/)).toBeInTheDocument();
    expect(screen.getByText("security")).toBeInTheDocument();
    expect(screen.getByText("Imported")).toBeInTheDocument();
    expect(screen.getByText("needs vetting")).toBeInTheDocument();
    expect(screen.getByText("3 agents")).toBeInTheDocument();
    expect(screen.getByText("v1")).toBeInTheDocument();
    expect(screen.queryByText(/accept/)).not.toBeInTheDocument();
  });

  it("toggling enabled does not open the skill; clicking the card does", () => {
    const { onSelect, onToggle } = renderCard();
    fireEvent.click(screen.getByRole("switch", { name: "Enable phantom-api-gate" }));
    expect(onToggle).toHaveBeenCalledWith(true);
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("phantom-api-gate"));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("the delete button asks to delete without opening the card", () => {
    const { onSelect, onDelete } = renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Delete phantom-api-gate" }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("the switch is not nested inside the control that opens the card", () => {
    renderCard({ active: true });
    const open = screen.getByRole("button", { name: "phantom-api-gate" });
    expect(open).toHaveAttribute("aria-current", "page");
    expect(open).not.toContainElement(screen.getByRole("switch"));
    expect(screen.getByRole("switch").closest("button:not([role=switch]), [role=button]")).toBeNull();
  });

  it("renders singular / zero counts", () => {
    renderCard({ agents: 1 });
    expect(screen.getByText("1 agent")).toBeInTheDocument();
    cleanup();
    renderCard({ agents: 0 });
    expect(screen.getByText("no agents")).toBeInTheDocument();
  });
});
