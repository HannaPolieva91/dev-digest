import { describe, it, expect } from "vitest";
import { ApiError } from "@/lib/api";
import { briefErrorMessage, focusHref } from "./helpers";

describe("focusHref", () => {
  it("encodes file and line", () => {
    expect(focusHref("r1", 482, "src/a b.ts", 12)).toBe("/repos/r1/pulls/482?tab=diff&file=src%2Fa+b.ts&line=12");
  });
  it("omits line when absent", () => {
    expect(focusHref("r1", 482, "src/a.ts")).toBe("/repos/r1/pulls/482?tab=diff&file=src%2Fa.ts");
  });
});

describe("briefErrorMessage", () => {
  it("maps known codes", () => {
    expect(briefErrorMessage(new ApiError("x", 409, "brief_model_not_configured", { key: "OPENAI_API_KEY" }))).toEqual({
      key: "errors.modelNotConfigured",
      values: { key: "OPENAI_API_KEY" },
    });
    expect(briefErrorMessage(new ApiError("x", 409, "brief_model_not_configured")).key).toBe("errors.modelNotConfiguredGeneric");
    expect(briefErrorMessage(new ApiError("x", 409, "brief_model_not_configured", { key: 3 })).key).toBe("errors.modelNotConfiguredGeneric");
    expect(briefErrorMessage(new ApiError("x", 409, "brief_generation_in_progress")).key).toBe("errors.inProgress");
    expect(briefErrorMessage(new ApiError("x", 422, "brief_empty_diff")).key).toBe("errors.emptyDiff");
    expect(briefErrorMessage(new ApiError("x", 502, "brief_generation_failed")).key).toBe("errors.failed");
    expect(briefErrorMessage(new ApiError("x", 500, "weird")).key).toBe("errors.failed");
  });
});
