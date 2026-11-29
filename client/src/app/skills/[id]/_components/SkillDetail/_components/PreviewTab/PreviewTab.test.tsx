import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Skill } from "@devdigest/shared";
import skills from "@messages/en/skills.json";

const BLOCK = '<skill name="pr-quality-rubric">\nApply when: Rubric.\n\n# PR Quality Rubric\n</skill>';
vi.mock("@/lib/hooks/skills", () => ({
  useSkillPromptBlock: () => ({ data: { block: BLOCK, tokens: 166 }, isError: false }),
}));

import { PreviewTab } from "./PreviewTab";

afterEach(cleanup);

const SKILL = {
  id: "sk1",
  name: "pr-quality-rubric",
  body: "# PR Quality Rubric\n\nAim for **worth the author's time** findings.",
} as Skill;

describe("PreviewTab", () => {
  it("renders the body as markdown", () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ skills }}>
        <PreviewTab skill={SKILL} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("heading", { name: "PR Quality Rubric" })).toBeInTheDocument();
    expect(screen.getByText("worth the author's time").tagName).toBe("STRONG");
  });

  it("expands the exact prompt block with its token count", () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ skills }}>
        <PreviewTab skill={SKILL} />
      </NextIntlClientProvider>,
    );
    const toggle = screen.getByRole("button", { name: "Exact prompt block · 166 tokens" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("exact-prompt-block")).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.getByTestId("exact-prompt-block").textContent).toBe(BLOCK);
  });
});
