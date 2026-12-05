import { describe, expect, it } from "vitest";
import { assertDateRange, normalizeAccountId } from "../src/validate.js";

describe("assertDateRange", () => {
  it("accepts a normal range and a 366-day range", () => {
    expect(() => assertDateRange("2026-01-01", "2026-01-31")).not.toThrow();
    expect(() => assertDateRange("2025-01-01", "2026-01-01")).not.toThrow(); // 366 days inclusive
  });
  it("rejects an impossible date", () => {
    expect(() => assertDateRange("2026-13-01", "2026-12-31")).toThrow(/YYYY-MM-DD/);
    expect(() => assertDateRange("2026-02-30", "2026-03-05")).toThrow(/YYYY-MM-DD/);
  });
  it("rejects a start after the end", () => {
    expect(() => assertDateRange("2026-02-01", "2026-01-01")).toThrow(/before/);
  });
  it("rejects more than 366 days", () => {
    expect(() => assertDateRange("2025-01-01", "2026-01-02")).toThrow(/366/);
  });
});

describe("normalizeAccountId", () => {
  it("strips dashes for Google", () => {
    expect(normalizeAccountId("google", "123-456-7890")).toBe("1234567890");
  });
  it("strips act_ and spaces for Meta", () => {
    expect(normalizeAccountId("meta", " act_123456 ")).toBe("123456");
  });
  it("rejects anything that is not digits", () => {
    expect(() => normalizeAccountId("google", "abc")).toThrow(/account id/i);
    expect(() => normalizeAccountId("meta", "12")).toThrow(/account id/i);
  });
});
