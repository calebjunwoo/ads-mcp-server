import { describe, expect, it } from "vitest";
import { redact } from "../src/redact.js";

describe("redact", () => {
  it("removes every secret, including repeats and URL-encoded forms", () => {
    const out = redact("bad token abc123 and abc123 again, enc abc%20def", ["abc123", "abc def"]);
    expect(out).not.toContain("abc123");
    expect(out).not.toContain("abc%20def");
    expect(out).toContain("[redacted]");
  });

  it("ignores empty or very short secrets instead of mangling the text", () => {
    expect(redact("hello", ["", "h"])).toBe("hello");
  });
});
