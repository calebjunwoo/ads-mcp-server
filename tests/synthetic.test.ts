import { describe, expect, it } from "vitest";
import { derive, sumRows } from "../src/metrics.js";
import { SYNTHETIC_ANOMALIES, createSyntheticProvider } from "../src/synthetic.js";
import type { Row } from "../src/types.js";

const range = { startDate: "2026-10-20", endDate: "2026-12-18" }; // 60 days

describe("synthetic provider", () => {
  it("lists accounts for both channels, one currency each, two currencies overall", async () => {
    const p = createSyntheticProvider();
    const all = await p.listAccounts();
    expect(new Set(all.map((a) => a.channel))).toEqual(new Set(["google", "meta"]));
    expect(new Set(all.map((a) => a.currency)).size).toBeGreaterThan(1);
    expect((await p.listAccounts("meta")).every((a) => a.channel === "meta")).toBe(true);
  });

  it("is reproducible for a seed and differs across seeds", async () => {
    const [acc] = await createSyntheticProvider().listAccounts("google");
    const q = { channel: "google" as const, accountId: acc!.id, ...range };
    const a = await createSyntheticProvider(1).fetchRows(q);
    const b = await createSyntheticProvider(1).fetchRows(q);
    const c = await createSyntheticProvider(2).fetchRows(q);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it("gives the same day the same numbers whatever the range", async () => {
    const [acc] = await createSyntheticProvider().listAccounts("meta");
    const p = createSyntheticProvider();
    const wide = await p.fetchRows({ channel: "meta", accountId: acc!.id, ...range });
    const narrow = await p.fetchRows({ channel: "meta", accountId: acc!.id, startDate: "2026-11-01", endDate: "2026-11-05" });
    const pick = (rows: Row[]) => rows.filter((r) => r.date >= "2026-11-01" && r.date <= "2026-11-05");
    expect(pick(wide)).toEqual(narrow);
  });

  it("rejects an unknown account", async () => {
    await expect(createSyntheticProvider().fetchRows({ channel: "google", accountId: "999999", ...range })).rejects.toThrow(/unknown/i);
  });

  it("has every injected anomaly inside the data and clearly off its trailing median", async () => {
    const p = createSyntheticProvider();
    expect(SYNTHETIC_ANOMALIES.length).toBeGreaterThanOrEqual(3);
    for (const an of SYNTHETIC_ANOMALIES) {
      const rows = (await p.fetchRows({ channel: an.channel, accountId: an.account_id, ...range })).filter(
        (r) => r.campaign_id === an.campaign_id,
      );
      const day = rows.find((r) => r.date === an.date)!;
      expect(day).toBeDefined();
      const prior = rows.filter((r) => r.date < an.date).slice(-14);
      const med = (xs: number[]) => [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)]!;
      const metric = (r: Row) => (an.metric === "spend" ? r.spend : (derive(sumRows([r])) as unknown as Record<string, number | null>)[an.metric]!);
      const base = med(prior.map(metric));
      if (an.metric === "ctr") expect(metric(day)).toBeLessThan(base * 0.4);
      else expect(metric(day)).toBeGreaterThan(base * 3);
    }
  });
});
