import { describe, expect, it } from "vitest";
import { derive, sumRows } from "../src/metrics.js";
import type { Row } from "../src/types.js";

const zero = { spend: 0, impressions: 0, clicks: 0, conversions: 0, conversion_value: 0 };

describe("derive", () => {
  it("computes ctr, cpc, cpa and roas", () => {
    const d = derive({ spend: 100, impressions: 10000, clicks: 200, conversions: 10, conversion_value: 500 });
    expect(d).toEqual({ ctr: 0.02, cpc: 0.5, cpa: 10, roas: 5 });
  });
  it("returns null for ctr when impressions are 0", () => {
    expect(derive({ ...zero, spend: 5, clicks: 1 }).ctr).toBeNull();
  });
  it("returns null for cpc when clicks are 0", () => {
    expect(derive({ ...zero, spend: 5 }).cpc).toBeNull();
  });
  it("returns null for cpa when conversions are 0", () => {
    expect(derive({ ...zero, spend: 5 }).cpa).toBeNull();
  });
  it("returns null for roas when spend is 0", () => {
    expect(derive({ ...zero, conversion_value: 5 }).roas).toBeNull();
  });
});

describe("sumRows", () => {
  it("is all zeros for no rows", () => {
    expect(sumRows([])).toEqual(zero);
  });
  it("adds every field", () => {
    const row = (spend: number): Row => ({
      date: "2026-01-01", channel: "google", account_id: "1", campaign_id: "c", campaign_name: "C",
      currency: "USD", spend, impressions: 10, clicks: 2, conversions: 1, conversion_value: 20,
    });
    expect(sumRows([row(1), row(2)])).toEqual({ spend: 3, impressions: 20, clicks: 4, conversions: 2, conversion_value: 40 });
  });
});
