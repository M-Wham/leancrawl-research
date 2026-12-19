import { describe, expect, it } from "vitest";
import { safeNextPath } from "./auth";
import { isHttpUrl } from "./runs";

describe("safeNextPath", () => {
  it.each(["/protected/runs/1", "/protected?tab=1#top", "/"])("keeps same-site path %s", (next) => {
    expect(safeNextPath(next)).toBe(next);
  });

  it.each([
    null,
    "",
    "protected",
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "/%09/evil.example".replace("%09", "\t"),
    "/\r\n//evil.example",
    "/\u0000/evil.example",
  ])("falls back for %j", (next) => {
    expect(safeNextPath(next)).toBe("/protected");
  });

  it("keeps percent-encoded characters encoded", () => {
    // Already decoded once by searchParams; a literal %09 stays a harmless path segment.
    expect(safeNextPath("/%09/evil.example")).toBe("/%09/evil.example");
  });
});

describe("isHttpUrl", () => {
  it.each(["https://example.com/a", "http://example.com"])("accepts %s", (url) => {
    expect(isHttpUrl(url)).toBe(true);
  });

  it.each([
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    " javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "/relative/path",
    "not a url",
  ])("rejects %s", (url) => {
    expect(isHttpUrl(url)).toBe(false);
  });
});
