import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Skill } from "@devdigest/shared";
import skills from "@messages/en/skills.json";
import { ApiError } from "@/lib/api";
import { ToastProvider } from "@/lib/toast";

const push = vi.fn();
const replace = vi.fn();
const remove = vi.fn();
let search = new URLSearchParams("tab=config");
let skillQuery: { data?: Skill; isLoading: boolean; isError: boolean; error?: unknown; refetch: () => void };

const sk = (id: string, name: string, extra: Partial<Skill> = {}): Skill => ({
  id,
  name,
  description: `d ${name}`,
  type: "rubric",
  source: "manual",
  body: "# Rule\nBody",
  enabled: true,
  version: 5,
  evidence_files: null,
  ...extra,
});
const LIST = [sk("a", "pr-quality-rubric"), sk("b", "no-then-chains", { type: "convention" })];

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "a" }),
  useSearchParams: () => search,
  useRouter: () => ({ push, replace }),
}));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/lib/hooks/skills", () => ({
  useSkills: () => ({ data: LIST, isLoading: false, isError: false }),
  useSkillsSummary: () => ({ data: [{ skill_id: "a", agents: 3, accept_rate: null }] }),
  useSkill: () => skillQuery,
  useUpdateSkill: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteSkill: () => ({
    mutate: (id: string, opts: { onSuccess: () => void }) => {
      remove(id);
      opts.onSuccess();
    },
    isPending: false,
  }),
  useSkillPromptBlock: () => ({ data: { block: "<skill>", tokens: 166 } }),
}));

import SkillDetailPage from "./page";

function renderPage() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ skills }}>
      <ToastProvider>
        <SkillDetailPage />
      </ToastProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  push.mockReset();
  replace.mockReset();
  remove.mockReset();
  search = new URLSearchParams("tab=config");
  skillQuery = { data: LIST[0], isLoading: false, isError: false, refetch: vi.fn() };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("/skills/:id", () => {
  it("renders the list and the header (name, type, version) with the selected card highlighted", () => {
    renderPage();
    expect(screen.getByRole("heading", { name: "pr-quality-rubric" })).toBeInTheDocument();
    // header chip + the chip next to "Configuration" (as in the design) + one per card
    expect(screen.getAllByText("v5")).toHaveLength(2 + LIST.length);
    expect(screen.getByText("3 agents")).toBeInTheDocument();
    const cards = screen.getAllByRole("button").filter((b) => b.getAttribute("aria-current") === "page");
    expect(cards).toHaveLength(1);
    expect(screen.getByTestId("skill-tab-config")).toBeInTheDocument();
  });

  it("clicking another card opens it on Config; clicking a tab replaces ?tab=", () => {
    renderPage();
    fireEvent.click(screen.getByText("no-then-chains"));
    expect(push).toHaveBeenCalledWith("/skills/b?tab=config");
    fireEvent.click(screen.getByText("Versions"));
    expect(replace).toHaveBeenCalledWith("/skills/a?tab=versions");
  });

  it("falls back to Config for an unknown or deferred tab", () => {
    search = new URLSearchParams("tab=evals");
    renderPage();
    expect(screen.getByTestId("skill-tab-config")).toBeInTheDocument();
  });

  it("shows 'Skill not found' on a 404", () => {
    skillQuery = { isLoading: false, isError: true, error: new ApiError("nope", 404), refetch: vi.fn() };
    renderPage();
    expect(screen.getByText("Skill not found")).toBeInTheDocument();
  });

  it("deleting from a card asks first; only deleting the open skill leaves its page", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Delete no-then-chains" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete no-then-chains" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(remove).toHaveBeenCalledWith("b");
    expect(replace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete pr-quality-rubric" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(replace).toHaveBeenCalledWith("/skills");
  });

  describe("unsaved-changes guard (client-side navigation)", () => {
    const editBody = () =>
      fireEvent.change(screen.getByRole("textbox", { name: "Skill body" }), { target: { value: "# edited" } });

    it("navigates without asking when nothing changed", () => {
      const confirm = vi.spyOn(window, "confirm");
      renderPage();
      fireEvent.click(screen.getByText("no-then-chains"));
      expect(confirm).not.toHaveBeenCalled();
      expect(push).toHaveBeenCalledWith("/skills/b?tab=config");
    });

    it("clicking another card with unsaved edits asks; Cancel stays, OK leaves", () => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
      renderPage();
      editBody();
      fireEvent.click(screen.getByText("no-then-chains"));
      expect(confirm).toHaveBeenCalledWith("You have unsaved changes to this skill. Discard them?");
      expect(push).not.toHaveBeenCalled();
      expect(screen.getByRole("textbox", { name: "Skill body" })).toHaveValue("# edited");
      fireEvent.click(screen.getByText("no-then-chains"));
      expect(push).toHaveBeenCalledWith("/skills/b?tab=config");
    });

    it("clicking another tab with unsaved edits asks; Cancel stays, OK switches", () => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
      renderPage();
      editBody();
      fireEvent.click(screen.getByText("Preview"));
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(replace).not.toHaveBeenCalled();
      fireEvent.click(screen.getByText("Preview"));
      expect(replace).toHaveBeenCalledWith("/skills/a?tab=preview");
      // confirmed → the edits are really gone, not just navigated away from
      expect(screen.getByRole("textbox", { name: "Skill body" })).toHaveValue(LIST[0]!.body);
    });

    it("registers a beforeunload prompt only while dirty", () => {
      renderPage();
      const clean = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(clean);
      expect(clean.defaultPrevented).toBe(false);
      editBody();
      const dirty = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(dirty);
      expect(dirty.defaultPrevented).toBe(true);
    });
  });
});
