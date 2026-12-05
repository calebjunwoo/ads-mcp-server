import type { Derived, Row, Totals } from "./types.js";

const ratio = (num: number, den: number): number | null => (den > 0 ? num / den : null);

export function sumRows(rows: Row[]): Totals {
  const t: Totals = { spend: 0, impressions: 0, clicks: 0, conversions: 0, conversion_value: 0 };
  for (const r of rows) {
    t.spend += r.spend;
    t.impressions += r.impressions;
    t.clicks += r.clicks;
    t.conversions += r.conversions;
    t.conversion_value += r.conversion_value;
  }
  return t;
}

/** Derived metrics live here and nowhere else. A zero denominator gives null. */
export function derive(t: Totals): Derived {
  return {
    ctr: ratio(t.clicks, t.impressions),
    cpc: ratio(t.spend, t.clicks),
    cpa: ratio(t.spend, t.conversions),
    roas: ratio(t.conversion_value, t.spend),
  };
}
