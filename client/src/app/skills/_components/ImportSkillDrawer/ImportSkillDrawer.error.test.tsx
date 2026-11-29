/** A failed import preview is reported once: inline, without the global mutation toast. */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import skills from "@messages/en/skills.json";
import { ApiError, api } from "@/lib/api";
import { ToastProvider } from "@/lib/toast";
import { createQueryClient } from "@/lib/providers";
import { ImportSkillDrawer } from "./ImportSkillDrawer";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const renderDrawer = () =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <NextIntlClientProvider locale="en" messages={{ skills }}>
        <ToastProvider>
          <ImportSkillDrawer onClose={() => {}} onImported={() => {}} />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
const upload = () =>
  fireEvent.change(screen.getByTestId("skill-import-input"), { target: { files: [new File(["# x"], "x.md")] } });

describe("ImportSkillDrawer errors", () => {
  it("a failed preview shows the message exactly once", async () => {
    vi.spyOn(api, "post").mockRejectedValue(new ApiError("The archive has no SKILL.md.", 422));
    renderDrawer();
    upload();
    expect(await screen.findByRole("alert")).toHaveTextContent("The archive has no SKILL.md.");
    expect(screen.getAllByText("The archive has no SKILL.md.")).toHaveLength(1);
  });

  it("a failed save still raises the global toast", async () => {
    const preview = { name: "n", description: "d", type: "custom", body: "b", files: [], warnings: [] };
    vi.spyOn(api, "post").mockResolvedValueOnce(preview).mockRejectedValueOnce(new ApiError("Name is taken.", 409));
    renderDrawer();
    upload();
    fireEvent.click(await screen.findByRole("button", { name: "Save as disabled skill" }));
    await waitFor(() => expect(screen.getAllByText("Name is taken.")).toHaveLength(1));
  });
});
