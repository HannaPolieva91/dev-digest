import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ConventionCandidate } from "@devdigest/shared";
import conventions from "@messages/en/conventions.json";
import { ApiError } from "@/lib/api";
import { createQueryClient } from "@/lib/providers";
import { notify, ToastProvider } from "@/lib/toast";

const api = { get: vi.fn(), post: vi.fn(), patch: vi.fn() };
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  api: {
    get: (...a: unknown[]) => api.get(...a),
    post: (...a: unknown[]) => api.post(...a),
    patch: (...a: unknown[]) => api.patch(...a),
  },
}));
vi.mock("next/navigation", () => ({ useParams: () => ({ repoId: "r1" }) }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: { id: "r1", name: "payments-api", full_name: "acme/payments-api" } }),
  useRepoNotFound: () => repoMissing,
}));

vi.mock("@/components/repo-not-found", () => ({ RepoNotFound: () => <p>No such repo</p> }));
let repoMissing = false;

import ConventionsPage from "./page";

const candidate = (id: string, extra: Partial<ConventionCandidate> = {}): ConventionCandidate => ({
  id,
  rule: `Rule ${id}`,
  evidence_path: "src/api/users.ts",
  evidence_snippet: "const user = await db.users.find(id);",
  confidence: 0.91,
  status: "pending",
  start_line: 23,
  end_line: 31,
  commit_sha: "abc",
  github_url: "https://github.com/acme/payments-api/blob/abc/src/api/users.ts#L23-L31",
  ...extra,
});

let rows: ConventionCandidate[];

const tree = (qc: ReturnType<typeof createQueryClient>) => (
  <NextIntlClientProvider locale="en" messages={{ conventions }}>
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <ConventionsPage />
      </ToastProvider>
    </QueryClientProvider>
  </NextIntlClientProvider>
);

function renderPage(qc = createQueryClient()) {
  return render(tree(qc));
}

beforeEach(() => {
  repoMissing = false;
  rows = [candidate("a"), candidate("b")];
  api.get.mockReset().mockImplementation(async () => rows);
  api.post.mockReset();
  api.patch.mockReset().mockImplementation(async (url: string, patch: Partial<ConventionCandidate>) => ({
    ...rows.find((r) => url.endsWith(r.id))!,
    ...patch,
  }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("/repos/:repoId/conventions", () => {
  it("offers the first run from the empty state and shows the result", async () => {
    rows = [];
    api.post.mockImplementation(async () => {
      rows = [candidate("a")];
      return { candidates: rows, found: 1, dropped: 0 };
    });
    renderPage();
    await screen.findByText("No conventions extracted yet");
    expect(screen.queryByRole("button", { name: "Re-scan" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Run extraction" }));
    await screen.findByText("Rule a");
    expect(api.post).toHaveBeenCalledWith("/repos/r1/conventions/extract");
    expect(screen.getByRole("button", { name: "Re-scan" })).toBeEnabled();
  });

  it("shows loading and keeps Run disabled while running, also after reopening the page", async () => {
    rows = [];
    api.post.mockReturnValue(new Promise(() => {}));
    const qc = createQueryClient();
    const first = renderPage(qc);
    fireEvent.click(await screen.findByRole("button", { name: "Run extraction" }));
    expect(await screen.findByRole("button", { name: "Scanning…" })).toBeDisabled();
    first.unmount();

    renderPage(qc);
    expect(await screen.findByRole("button", { name: "Scanning…" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Run extraction" })).not.toBeInTheDocument();
  });

  it("disables Re-scan while running", async () => {
    api.post.mockReturnValue(new Promise(() => {}));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Re-scan" }));
    expect(await screen.findByRole("button", { name: "Scanning…" })).toBeDisabled();
    expect(screen.getByText("Rule a")).toBeInTheDocument();
  });

  it.each([
    ["repo_intel_off", "Repository intelligence is off"],
    ["repo_not_cloned", "not cloned yet"],
    ["repo_not_indexed", "not indexed yet"],
    ["llm_key_missing", "No API key for openrouter. Add the key in Settings."],
    ["extraction_failed", "The run failed. Nothing was changed."],
    ["something_else", "Extraction failed: boom"],
  ])("explains %s on the page, without a toast", async (code, message) => {
    const toast = vi.spyOn(notify, "error");
    api.post.mockRejectedValue(new ApiError("boom", 409, code, { provider: "openrouter" }));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Re-scan" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(toast).not.toHaveBeenCalled();
    expect(screen.getByText("Rule a")).toBeInTheDocument();
  });

  it("reports a run where nothing was grounded and keeps the old candidates", async () => {
    api.post.mockResolvedValue({ candidates: [], found: 4, dropped: 4 });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Re-scan" }));
    expect(await screen.findByText(/4 found, 4 dropped without evidence/)).toBeInTheDocument();
    expect(screen.getByText("Rule a")).toBeInTheDocument();
  });

  it("says how many candidates a re-scan added and how many decisions it kept", async () => {
    rows = [candidate("a", { status: "accepted" }), candidate("b", { status: "rejected" }), candidate("c")];
    api.post.mockResolvedValue({ candidates: [candidate("d")], found: 3, dropped: 1 });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Re-scan" }));
    expect(
      await screen.findByText("Scan finished: 1 new candidate, 2 accepted or rejected kept."),
    ).toBeInTheDocument();
  });

  it("says so when a re-scan only repeated what was already decided", async () => {
    rows = [candidate("a", { status: "accepted" })];
    api.post.mockResolvedValue({ candidates: [], found: 2, dropped: 0 });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Re-scan" }));
    expect(
      await screen.findByText("Scan finished: no new candidates, 1 accepted or rejected kept."),
    ).toBeInTheDocument();
  });

  it("shows evidence with its lines, a GitHub link and the confidence", async () => {
    rows = [candidate("a")];
    renderPage();
    const link = await screen.findByRole("link", { name: "src/api/users.ts:L23–L31" });
    expect(link).toHaveAttribute("href", rows[0]!.github_url);
    expect(link).toHaveAttribute("target", "_blank");
    expect(screen.getByText("const user = await db.users.find(id);")).toBeInTheDocument();
    expect(screen.getByText("91%")).toBeInTheDocument();
  });

  it("rejects, shows the Rejected badge, and takes the decision back", async () => {
    rows = [candidate("a")];
    renderPage();
    const card = await screen.findByRole("article");
    const reject = () => within(card).getByRole("button", { name: "Reject" });

    fireEvent.click(reject());
    expect(await within(card).findByText("Rejected")).toBeInTheDocument();
    expect(api.patch).toHaveBeenLastCalledWith("/conventions/a", { status: "rejected" });
    expect(reject()).toHaveAttribute("aria-pressed", "true");

    await waitFor(() => expect(reject()).toBeEnabled());
    fireEvent.click(reject());
    await waitFor(() => expect(within(card).queryByText("Rejected")).not.toBeInTheDocument());
    expect(api.patch).toHaveBeenLastCalledWith("/conventions/a", { status: "pending" });
  });

  // The repos list loads after the first render, so the flag flips on a mounted page.
  it("switches to the missing-repo state on a mounted page without breaking hooks", async () => {
    const qc = createQueryClient();
    const view = renderPage(qc);
    await screen.findByText("Rule a");
    repoMissing = true;
    view.rerender(tree(qc));
    expect(screen.getByText("No such repo")).toBeInTheDocument();
    repoMissing = false;
    view.rerender(tree(qc));
    expect(screen.getByText("Rule a")).toBeInTheDocument();
  });

  it("opens the skill modal only once something is accepted", async () => {
    rows = [candidate("a")];
    renderPage();
    const button = await screen.findByRole("button", { name: "Accept as Skill" });
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("accepts a candidate", async () => {
    rows = [candidate("a")];
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    expect(await screen.findByText("Accepted")).toBeInTheDocument();
  });

  it("says why the rule cannot be saved", async () => {
    rows = [candidate("a")];
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Edit rule" }));
    const box = screen.getByRole("textbox", { name: "Rule text" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.change(box, { target: { value: "  " } });
    expect(screen.getByRole("alert")).toHaveTextContent("Enter the rule text.");
    fireEvent.change(box, { target: { value: "x".repeat(501) } });
    expect(screen.getByRole("alert")).toHaveTextContent("longer than 500 characters");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.change(box, { target: { value: "Fine." } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("edits the rule inline; blank cannot be saved and Cancel restores", async () => {
    rows = [candidate("a")];
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Edit rule" }));
    const box = screen.getByRole("textbox", { name: "Rule text" });
    fireEvent.change(box, { target: { value: "   " } });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Rule a")).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Edit rule" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Rule text" }), { target: { value: " New rule " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("New rule", { selector: "p" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(api.patch).toHaveBeenCalledWith("/conventions/a", { rule: "New rule" });
  });
});
