import { describe, expect, it } from "vitest";
import { findAnomalies } from "../src/anomalies.js";
import { createSyntheticProvider, SYNTHETIC_ANOMALIES } from "../src/synthetic.js";
import type { Row } from "../src/types.js";

function day(i: number): string {
  return new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
}

function series(values: number[], over: Partial<Row> = {}): Row[] {
  return values.map((spend, i) => ({
    date: day(i), channel: "google", account_id: "1", campaign_id: "c1", campaign_name: "Camp",
    currency: "USD", spend, impressions: 10000, clicks: 200, conversions: 10, conversion_value: 500, ...over,
  }));
}

describe("findAnomalies", () => {
  it("flags the one spike in a perfectly flat series (MAD = 0)", () => {
    const values = Array(20).fill(100);
    values[15] = 500;
    const { anomalies } = findAnomalies(series(values), { metric: "spend" });
    expect(anomalies.map((a) => a.date)).toEqual([day(15)]);
    expect(anomalies[0]!.observed).toBe(500);
    expect(anomalies[0]!.expected).toBe(100);
    expect(anomalies[0]!.score).toBeGreaterThan(3.5);
  });

  it("flags nothing in a noisy but clean series, yet still flags a real spike in it", () => {
    const values = Array.from({ length: 30 }, (_, i) => 100 + ((i * 37) % 41) - 20);
    expect(findAnomalies(series(values), { metric: "spend" }).anomalies).toEqual([]);
    values[25] = 190;
    expect(findAnomalies(series(values), { metric: "spend" }).anomalies.map((a) => a.date)).toEqual([day(25)]);
  });

  it("lists a campaign with many rows but too few defined cpa days under skipped", () => {
    const rows = series(Array(30).fill(100)).map((r, i) => (i < 5 ? r : { ...r, conversions: 0, conversion_value: 0 }));
    const res = findAnomalies(rows, { metric: "cpa" });
    expect(res.anomalies).toEqual([]);
    expect(res.skipped).toEqual([{ campaign_id: "c1", reason: expect.stringMatching(/7/) }]);
  });

  it("builds the baseline from the previous 14 calendar days, not the previous 14 rows", () => {
    const rows = series(Array(10).fill(100));
    rows.push({ ...rows[0]!, date: "2026-03-15", spend: 500 });
    const res = findAnomalies(rows, { metric: "spend" });
    expect(res.anomalies).toEqual([]);
    expect(res.skipped).toHaveLength(0);
  });

  it("skips a campaign with fewer than 7 prior days of history", () => {
    const { anomalies, skipped } = findAnomalies(series([100, 100, 100, 100, 900]), { metric: "spend" });
    expect(anomalies).toEqual([]);
    expect(skipped).toEqual([{ campaign_id: "c1", reason: expect.stringMatching(/7/) }]);
  });

  it("does not flag a cpa day with zero conversions as infinity", () => {
    const rows = series(Array(20).fill(100));
    rows[15] = { ...rows[15]!, conversions: 0, conversion_value: 0 };
    const { anomalies } = findAnomalies(rows, { metric: "cpa" });
    expect(anomalies).toEqual([]);
  });

  it("a lower sensitivity threshold flags more", () => {
    const values = Array.from({ length: 30 }, (_, i) => 100 + ((i * 37) % 11) - 5);
    values[20] = 112;
    const strict = findAnomalies(series(values), { metric: "spend", sensitivity: 8 }).anomalies.length;
    const loose = findAnomalies(series(values), { metric: "spend", sensitivity: 1 }).anomalies.length;
    expect(loose).toBeGreaterThan(strict);
  });

  it("finds every injected synthetic anomaly with at most one false flag", async () => {
    const p = createSyntheticProvider();
    let falseFlags = 0;
    for (const metric of ["spend", "cpa", "ctr"] as const) {
      for (const acc of await p.listAccounts()) {
        const rows = await p.fetchRows({ channel: acc.channel, accountId: acc.id, startDate: "2026-10-20", endDate: "2026-12-18" });
        const { anomalies } = findAnomalies(rows, { metric });
        for (const a of anomalies) {
          const injected = SYNTHETIC_ANOMALIES.some((s) => s.campaign_id === a.campaign_id && s.date === a.date); // a 5x spend day also moves CPA: that is a true flag
          if (!injected) falseFlags++;
        }
        for (const s of SYNTHETIC_ANOMALIES.filter((x) => x.metric === metric && x.account_id === acc.id)) {
          expect(anomalies.some((a) => a.campaign_id === s.campaign_id && a.date === s.date)).toBe(true);
        }
      }
    }
    expect(falseFlags).toBeLessThanOrEqual(1);
  });
});
