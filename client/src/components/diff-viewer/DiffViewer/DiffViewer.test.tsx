import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord, PrFile } from "@devdigest/shared";
import shell from "@messages/en/shell.json";
import prReview from "@messages/en/prReview.json";
import { DiffViewer } from "./DiffViewer";
import type { DiffFindingApi } from "../findings";

afterEach(cleanup);

const FILE: PrFile = {
  path: "src/a.ts",
  additions: 2,
  deletions: 0,
  patch: "@@ -1,2 +1,3 @@\n const a = 1;\n const b = 2;\n+const c = 3;",
};

function finding(over: Partial<FindingRecord>): FindingRecord {
  return {
    id: "f",
    severity: "WARNING",
    category: "bug",
    title: "t",
    file: "src/a.ts",
    start_line: 3,
    end_line: 3,
    rationale: "because",
    suggestion: null,
    confidence: 0.9,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
    ...over,
  };
}

const CRIT = finding({ id: "f-crit", severity: "CRITICAL", title: "Leaked secret" });
const OFF_PATCH = finding({ id: "f-off", start_line: 99, end_line: 99, title: "Off the patch" });
const DISMISSED = finding({
  id: "f-dis",
  severity: "SUGGESTION",
  title: "Minor naming",
  dismissed_at: "2026-12-01T00:00:00Z",
});

function renderDiff(api?: Partial<DiffFindingApi>, files: PrFile[] = [FILE]) {
  const onAction = vi.fn();
  const findings: DiffFindingApi | undefined = api
    ? { findings: [], showFindings: true, pending: false, onAction, ...api }
    : undefined;
  render(
    <NextIntlClientProvider locale="en" messages={{ shell, prReview }}>
      <DiffViewer files={files} findings={findings} />
    </NextIntlClientProvider>,
  );
  return { onAction };
}

describe("DiffViewer findings", () => {
  it("renders dot, stripe label, anchored + unplaced findings and acts on them", () => {
    const { onAction } = renderDiff({ findings: [CRIT, OFF_PATCH, DISMISSED] });

    expect(screen.getByRole("img", { name: "Has findings" })).toBeInTheDocument();
    expect(screen.getByText("blocker")).toBeInTheDocument();
    // dismissed suggestion has no stripe label of its own
    expect(screen.queryByText("suggestion")).not.toBeInTheDocument();

    expect(screen.getByText("Leaked secret")).toBeInTheDocument();
    expect(screen.getByText("Minor naming")).toBeInTheDocument();
    expect(screen.getByText("dismissed")).toBeInTheDocument();
    expect(screen.getByText("1 finding not on a changed line")).toBeInTheDocument();
    expect(screen.getByText("Off the patch")).toBeInTheDocument();

    fireEvent.click(screen.getAllByText("Dismiss")[0]!);
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction.mock.calls[0]![1]).toBe("dismiss");
    expect(["f-crit", "f-dis"]).toContain(onAction.mock.calls[0]![0]);
  });

  it("hides comments but keeps dot and stripe label when showFindings is false", () => {
    renderDiff({ findings: [CRIT, OFF_PATCH, DISMISSED], showFindings: false });
    expect(screen.queryByText("Leaked secret")).not.toBeInTheDocument();
    expect(screen.queryByText("Off the patch")).not.toBeInTheDocument();
    expect(screen.queryByText("Minor naming")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Has findings" })).toBeInTheDocument();
    expect(screen.getByText("blocker")).toBeInTheDocument();
  });

  it("shows no dot when every finding of the file is dismissed, and none without the prop", () => {
    renderDiff({ findings: [DISMISSED] });
    expect(screen.queryByRole("img", { name: "Has findings" })).not.toBeInTheDocument();
    expect(screen.getByText("Minor naming")).toBeInTheDocument();
    cleanup();
    renderDiff(undefined);
    expect(screen.getByText("const c = 3;")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Has findings" })).not.toBeInTheDocument();
  });

  it("puts findings of a file without a patch in the unplaced block", () => {
    renderDiff({ findings: [CRIT] }, [{ ...FILE, patch: null }]);
    expect(screen.getByText("1 finding not on a changed line")).toBeInTheDocument();
    expect(screen.getByText("Leaked secret")).toBeInTheDocument();
  });
});

describe("DiffViewer focus", () => {
  it("opens a large focused file and scrolls to its line", () => {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    const big: PrFile = { ...FILE, additions: 5000 };
    render(
      <NextIntlClientProvider locale="en" messages={{ shell, prReview }}>
        <DiffViewer files={[big]} focus={{ file: "src/a.ts", line: 3 }} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("const c = 3;")).toBeInTheDocument();
    expect(scrolled.some((el) => el.textContent?.includes("const c = 3;"))).toBe(true);
  });
});
