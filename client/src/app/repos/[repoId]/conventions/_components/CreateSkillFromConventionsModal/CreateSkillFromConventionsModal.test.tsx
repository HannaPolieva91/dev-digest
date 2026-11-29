import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ConventionCandidate } from "@devdigest/shared";
import conventions from "@messages/en/conventions.json";
import { CreateSkillFromConventionsModal } from "./CreateSkillFromConventionsModal";

const candidate = (id: string, status: ConventionCandidate["status"]): ConventionCandidate => ({
  id,
  rule: `Rule ${id}.`,
  evidence_path: `src/${id}.ts`,
  evidence_snippet: "const a = await load();",
  confidence: 0.9,
  status,
  start_line: 1,
  end_line: 3,
  commit_sha: "abc",
  github_url: null,
});

const onSubmit = vi.fn();
const onClose = vi.fn();

function renderModal(extra: { pending?: boolean; error?: string } = {}) {
  render(
    <NextIntlClientProvider locale="en" messages={{ conventions }}>
      <CreateSkillFromConventionsModal
        repoName="payments-api"
        candidates={[candidate("yes", "accepted"), candidate("no", "rejected")]}
        onSubmit={onSubmit}
        onClose={onClose}
        {...extra}
      />
    </NextIntlClientProvider>,
  );
  const [name, description, body] = screen.getAllByRole("textbox") as HTMLInputElement[];
  return { name: name!, description: description!, body: body! };
}
const create = () => screen.getByRole("button", { name: "Create skill" });

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("CreateSkillFromConventionsModal", () => {
  it("is pre-filled from accepted conventions only", () => {
    const f = renderModal();
    expect(f.name.value).toBe("repo-conventions");
    expect(f.description.value).toBe("1 house convention extracted from payments-api");
    expect(f.body.value).toContain("Rule yes.");
    expect(f.body.value).not.toContain("Rule no.");
  });

  it("lets name, description and body be edited before saving", () => {
    const f = renderModal();
    fireEvent.change(f.name, { target: { value: "my-skill" } });
    fireEvent.change(f.description, { target: { value: "Use on API changes." } });
    fireEvent.change(f.body, { target: { value: "# mine" } });
    fireEvent.click(create());
    expect(onSubmit).toHaveBeenCalledWith({ name: "my-skill", description: "Use on API changes.", body: "# mine" });
  });

  it("refuses an empty description and a body over 50 000 characters", () => {
    const f = renderModal();
    fireEvent.change(f.description, { target: { value: " " } });
    expect(create()).toBeDisabled();
    fireEvent.change(f.description, { target: { value: "ok" } });
    fireEvent.change(f.body, { target: { value: "x".repeat(50_001) } });
    expect(create()).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("longer than 50000");
  });

  it("closes on Cancel without saving", () => {
    renderModal();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows a save error and cannot be closed while saving", () => {
    renderModal({ pending: true, error: "Name taken" });
    expect(screen.getByRole("alert")).toHaveTextContent("Name taken");
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).not.toHaveBeenCalled();
  });
});
