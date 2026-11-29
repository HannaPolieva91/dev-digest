import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { act, render, screen, cleanup, fireEvent } from "@testing-library/react";
import React from "react";
import { NextIntlClientProvider } from "next-intl";
import type { Skill } from "@devdigest/shared";
import skills from "@messages/en/skills.json";
import { ToastProvider } from "@/lib/toast";

// Two useUpdateSkill instances: call order in ConfigTab is Save, then Enabled.
const mutate = vi.fn();
const toggleMutate = vi.fn();
let togglePending = false;
let hookCall = 0;
vi.mock("@/lib/hooks/skills", () => ({
  useUpdateSkill: () =>
    hookCall++ % 2 === 0 ? { mutate, isPending: false } : { mutate: toggleMutate, isPending: togglePending },
  useSkillPromptBlock: () => ({ data: { block: "<skill>", tokens: 166 } }),
}));

import { ConfigTab } from "./ConfigTab";
import { useSkillDraft } from "../../../../_hooks/useSkillDraft";

const SKILL: Skill = {
  id: "sk1",
  name: "pr-quality-rubric",
  description: "Rubric for evaluating overall PR quality.",
  type: "rubric",
  source: "manual",
  body: "# PR Quality Rubric\nEvaluate.",
  enabled: true,
  version: 5,
  evidence_files: null,
};

let dirty: boolean;
let saveSkill: (s: Skill) => void;
function Harness() {
  const [skill, setSkill] = React.useState(SKILL);
  saveSkill = setSkill;
  const edits = useSkillDraft(skill)!;
  dirty = edits.dirty;
  return <ConfigTab skill={skill} edits={edits} />;
}
function renderTab() {
  render(
    <NextIntlClientProvider locale="en" messages={{ skills }}>
      <ToastProvider>
        <Harness />
      </ToastProvider>
    </NextIntlClientProvider>,
  );
}
const body = () => screen.getByRole("textbox", { name: "Skill body" }) as HTMLTextAreaElement;

beforeEach(() => {
  mutate.mockReset();
  toggleMutate.mockReset();
  togglePending = false;
  hookCall = 0;
});
afterEach(cleanup);

describe("ConfigTab", () => {
  it("clean: exact token count, no unsaved badge, Save and Discard disabled", () => {
    renderTab();
    expect(screen.getByText("pr-quality-rubric.md")).toBeInTheDocument();
    expect(screen.getByText("166 tokens")).toBeInTheDocument();
    expect(screen.queryByText("unsaved")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save skill" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Discard" })).toBeDisabled();
  });

  it("editing the body shows unsaved + ~N tokens, reports dirty, and saves body + note", () => {
    renderTab();
    fireEvent.change(body(), { target: { value: SKILL.body + "\n## Scope\nStay in scope." } });
    expect(screen.getByText("unsaved")).toBeInTheDocument();
    expect(screen.getByText(/^~\d+ tokens$/)).toBeInTheDocument();
    expect(dirty).toBe(true);
    fireEvent.change(screen.getByPlaceholderText("What changed? (optional)"), { target: { value: "Added scope" } });
    fireEvent.click(screen.getByRole("button", { name: "Save skill" }));
    expect(mutate).toHaveBeenCalledWith(
      { id: "sk1", patch: { body: SKILL.body + "\n## Scope\nStay in scope.", version_note: "Added scope" } },
      expect.anything(),
    );
  });

  it("a metadata-only change saves without body or note", () => {
    renderTab();
    fireEvent.change(screen.getByDisplayValue("pr-quality-rubric"), { target: { value: "pr-quality" } });
    fireEvent.change(screen.getByPlaceholderText("What changed? (optional)"), { target: { value: "ignored" } });
    expect(screen.queryByText("unsaved")).not.toBeInTheDocument(); // badge tracks the body only
    fireEvent.click(screen.getByRole("button", { name: "Save skill" }));
    expect(mutate).toHaveBeenCalledWith({ id: "sk1", patch: { name: "pr-quality" } }, expect.anything());
  });

  it("Discard reverts the draft and clears dirty", () => {
    renderTab();
    fireEvent.change(body(), { target: { value: "changed" } });
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(body().value).toBe(SKILL.body);
    expect(dirty).toBe(false);
  });

  it("Tab in the editor inserts two spaces instead of moving focus", () => {
    renderTab();
    const el = body();
    el.focus();
    el.setSelectionRange(0, 0);
    fireEvent.keyDown(el, { key: "Tab" });
    expect(el.value.startsWith("  # PR Quality")).toBe(true);
  });

  it("the Enabled toggle saves immediately", () => {
    renderTab();
    fireEvent.click(screen.getByRole("switch"));
    expect(toggleMutate).toHaveBeenCalledWith({ id: "sk1", patch: { enabled: false } });
    expect(mutate).not.toHaveBeenCalled();
  });

  it("a pending toggle doesn't look like a save, and can't be fired twice", () => {
    togglePending = true;
    renderTab();
    fireEvent.change(body(), { target: { value: "# x" } });
    expect(screen.getByRole("button", { name: "Save skill" })).toBeEnabled();
    fireEvent.click(screen.getByRole("switch"));
    expect(toggleMutate).not.toHaveBeenCalled();
  });

  const finishSave = (bodyText: string) =>
    act(() => {
      const next = { ...SKILL, body: bodyText, version: 6 };
      saveSkill(next); // what the hook's cache update does
      mutate.mock.calls[0]![1].onSuccess(next);
    });

  it("a finished save leaves the form clean", () => {
    renderTab();
    fireEvent.change(body(), { target: { value: "# saved" } });
    fireEvent.click(screen.getByRole("button", { name: "Save skill" }));
    finishSave("# saved");
    expect(body().value).toBe("# saved");
    expect(dirty).toBe(false);
  });

  it("text typed while a save is in flight is kept", () => {
    renderTab();
    fireEvent.change(body(), { target: { value: "# saved" } });
    fireEvent.click(screen.getByRole("button", { name: "Save skill" }));
    fireEvent.change(body(), { target: { value: "# saved and more" } });
    finishSave("# saved");
    expect(body().value).toBe("# saved and more");
    expect(dirty).toBe(true);
  });

  it("Escape gives Tab back to the browser until focus leaves the editor", () => {
    renderTab();
    const el = body();
    expect(el).toHaveAccessibleDescription(/Press Esc, then Tab/);
    fireEvent.keyDown(el, { key: "Escape" });
    expect(fireEvent.keyDown(el, { key: "Tab" })).toBe(true); // default not prevented → focus moves on
    expect(el.value).toBe(SKILL.body);
    fireEvent.blur(el);
    expect(fireEvent.keyDown(el, { key: "Tab" })).toBe(false);
    expect(el.value).not.toBe(SKILL.body);
  });
});
