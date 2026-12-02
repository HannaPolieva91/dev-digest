import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Skill, SkillVersion } from "@devdigest/shared";
import skills from "@messages/en/skills.json";
import { ToastProvider } from "@/lib/toast";

const restore = vi.fn();
const at = (d: string) => new Date(`${d}T12:00:00`).toISOString();
const VERSIONS: SkillVersion[] = [
  { version: 3, body: "# Rubric\nkeep\nnew line", note: "Tightened scope rule", created_at: at("2026-05-30") },
  { version: 2, body: "# Rubric\nkeep\nold line", note: null, created_at: at("2026-04-18") },
  { version: 1, body: "# Rubric\nkeep\nnew line", note: null, created_at: at("2026-03-02") },
];
vi.mock("@/lib/hooks/skills", () => ({
  useSkillVersions: () => ({ data: VERSIONS, isLoading: false, isError: false }),
  useRestoreSkillVersion: () => ({ mutate: restore, isPending: false }),
}));

import { VersionsTab } from "./VersionsTab";

const SKILL = { id: "sk1", name: "pr-quality-rubric", version: 3, body: VERSIONS[0]!.body } as Skill;

function renderTab() {
  render(
    <NextIntlClientProvider locale="en" messages={{ skills }}>
      <ToastProvider>
        <VersionsTab skill={SKILL} />
      </ToastProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => restore.mockReset());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("VersionsTab", () => {
  it("lists versions newest first with note or automatic label, date, and Current on the latest", () => {
    renderTab();
    expect(screen.getByText("3 versions")).toBeInTheDocument();
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((r) => r.getAttribute("data-testid"))).toEqual(["version-3", "version-2", "version-1"]);
    expect(within(rows[0]!).getByText("Tightened scope rule")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("Current")).toBeInTheDocument();
    expect(within(rows[0]!).queryByRole("button", { name: /Restore/ })).not.toBeInTheDocument();
    expect(within(rows[1]!).getByText("Edited body")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("2026-04-18")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("Initial version")).toBeInTheDocument();
  });

  it("Diff shows removed and added lines against the current body", () => {
    renderTab();
    fireEvent.click(within(screen.getByTestId("version-2")).getByRole("button", { name: /Diff/ }));
    expect(screen.getByText("v2 → current (v3)")).toBeInTheDocument();
    const diff = screen.getByTestId("version-diff");
    expect(diff.querySelector('[data-kind="del"]')!.textContent).toContain("old line");
    expect(diff.querySelector('[data-kind="add"]')!.textContent).toContain("new line");
    expect(screen.getByText("+1 −1 lines")).toBeInTheDocument();
  });

  it("says so when the versions are too large to diff", () => {
    const original = VERSIONS[1]!.body;
    VERSIONS[1]!.body = "\n".repeat(6000);
    renderTab();
    fireEvent.click(within(screen.getByTestId("version-2")).getByRole("button", { name: /Diff/ }));
    expect(screen.getByText("These versions are too large to compare here.")).toBeInTheDocument();
    expect(screen.queryByTestId("version-diff")).not.toBeInTheDocument();
    VERSIONS[1]!.body = original;
  });

  it("Restore asks in a dialog; Cancel does nothing, Restore calls the restore hook", () => {
    renderTab();
    const btn = within(screen.getByTestId("version-2")).getByRole("button", { name: /Restore/ });
    fireEvent.click(btn);
    expect(screen.getByRole("dialog")).toHaveTextContent("Restore v2?");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(restore).not.toHaveBeenCalled();
    fireEvent.click(btn);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Restore" }));
    expect(restore).toHaveBeenCalledWith(2, expect.anything());
  });

  it("Restore is disabled for a version whose body equals the current one", () => {
    renderTab();
    expect(within(screen.getByTestId("version-1")).getByRole("button", { name: /Restore/ })).toBeDisabled();
  });
});
