import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { SkillImportPreview } from "@devdigest/shared";
import skills from "@messages/en/skills.json";
import { ToastProvider } from "@/lib/toast";

const previewResult: SkillImportPreview = {
  name: "flaky-test-patterns",
  description: "Use when a PR adds tests.",
  type: "convention",
  body: "# Flaky",
  files: [
    { path: "flaky/SKILL.md", status: "used", reason: null },
    { path: "flaky/scripts/detect.sh", status: "skipped", reason: "not markdown — never read or executed" },
  ],
  warnings: ["1 other file(s) in the archive were skipped and not stored."],
};
const mutateAsync = vi.fn().mockResolvedValue(previewResult);
const create = vi.fn();

vi.mock("@/lib/hooks/skills", () => ({
  usePreviewSkillImport: () => ({ mutateAsync, isPending: false }),
  useCreateSkill: () => ({ mutate: create, isPending: false }),
}));

import { ImportSkillDrawer } from "./ImportSkillDrawer";

afterEach(cleanup);

describe("ImportSkillDrawer", () => {
  it("previews the upload, lists skipped files, and saves only on confirm as imported_file", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ skills }}>
        <ToastProvider>
          <ImportSkillDrawer onClose={() => {}} onImported={() => {}} />
        </ToastProvider>
      </NextIntlClientProvider>,
    );
    const file = new File(["zipbytes"], "flaky.zip", { type: "application/zip" });
    fireEvent.change(screen.getByTestId("skill-import-input"), { target: { files: [file] } });

    await screen.findByText("flaky/scripts/detect.sh");
    expect(mutateAsync).toHaveBeenCalledWith({ filename: "flaky.zip", content_base64: expect.any(String) });
    expect(screen.getByText("not markdown — never read or executed")).toBeInTheDocument();
    expect(screen.getByText(/someone else's instructions/)).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Save as disabled skill" }));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith(
        { name: "flaky-test-patterns", description: "Use when a PR adds tests.", type: "convention", body: "# Flaky", source: "imported_file" },
        expect.anything(),
      ),
    );
  });
});
