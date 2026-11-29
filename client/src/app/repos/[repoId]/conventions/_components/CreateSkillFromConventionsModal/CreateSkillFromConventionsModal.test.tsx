import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ConventionCandidate } from "@devdigest/shared";
import conventions from "@messages/en/conventions.json";
import { ApiError } from "@/lib/api";
import { createQueryClient } from "@/lib/providers";
import { notify, ToastProvider } from "@/lib/toast";

const post = vi.fn();
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  api: { post: (...a: unknown[]) => post(...a) },
}));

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

const onClose = vi.fn();

function renderModal() {
  render(
    <NextIntlClientProvider locale="en" messages={{ conventions }}>
      <QueryClientProvider client={createQueryClient()}>
        <ToastProvider>
          <CreateSkillFromConventionsModal
            repoName="payments-api"
            candidates={[candidate("yes", "accepted"), candidate("no", "rejected")]}
            onClose={onClose}
          />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  const field = (name: string) => screen.getByRole("textbox", { name }) as HTMLInputElement;
  return { name: field("Name"), description: field("Description"), body: field("Skill body") };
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

  it("keeps the body heading in step with the name until the body is edited", () => {
    const f = renderModal();
    fireEvent.change(f.name, { target: { value: "api-$&-rules" } });
    expect(f.body.value).toMatch(/^# api-\$&-rules\n/);
    expect(f.body.value).toContain("Rule yes.");

    fireEvent.change(f.body, { target: { value: "# my heading\nmine" } });
    fireEvent.change(f.name, { target: { value: "other" } });
    expect(f.body.value).toBe("# my heading\nmine");
  });

  it("saves the edited fields as an extracted convention skill, then closes", async () => {
    post.mockResolvedValue({ id: "s1", name: "my-skill" });
    const f = renderModal();
    fireEvent.change(f.name, { target: { value: "my-skill" } });
    fireEvent.change(f.description, { target: { value: "Use on API changes." } });
    fireEvent.change(f.body, { target: { value: "# mine" } });
    fireEvent.click(create());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(post).toHaveBeenCalledWith("/skills", {
      name: "my-skill",
      description: "Use on API changes.",
      body: "# mine",
      type: "convention",
      source: "extracted",
      enabled: true,
      evidence_files: ["src/yes.ts"],
    });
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
    expect(post).not.toHaveBeenCalled();
  });

  it("stays open with the input on a duplicate name, without a toast", async () => {
    const toast = vi.spyOn(notify, "error");
    post.mockRejectedValue(new ApiError("exists", 409, "conflict"));
    const f = renderModal();
    fireEvent.change(f.description, { target: { value: "Mine." } });
    fireEvent.click(create());
    expect(await screen.findByRole("alert")).toHaveTextContent("“repo-conventions” already exists");
    expect(f.description.value).toBe("Mine.");
    expect(onClose).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("shows a validation error from the server", async () => {
    post.mockRejectedValue(new ApiError("Request validation failed", 422, "validation_error"));
    renderModal();
    fireEvent.click(create());
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save the skill: Request validation failed");
  });

  it("cannot be closed or resubmitted while saving", async () => {
    post.mockReturnValue(new Promise(() => {}));
    renderModal();
    fireEvent.click(create());
    expect(await screen.findByRole("button", { name: "Saving…" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).not.toHaveBeenCalled();
  });
});
