import { describe, expect, it } from "vitest";
import { safeNextPath } from "./runs";

describe("safeNextPath", () => {
  it("keeps same-site paths", () => {
    expect(safeNextPath("/protected/runs/1")).toBe("/protected/runs/1");
  });

  it.each([null, "", "https://evil.example", "//evil.example", "/\\evil.example", "protected"])(
    "falls back for %s",
    (next) => {
      expect(safeNextPath(next)).toBe("/protected");
    },
  );
});
