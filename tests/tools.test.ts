import { describe, expect, it } from "vitest";
import { createTools, schemas } from "../src/tools.js";
import { createSyntheticProvider, SYNTHETIC_ANOMALIES } from "../src/synthetic.js";
import { sumRows } from "../src/metrics.js";

const tools = createTools(createSyntheticProvider());
const range = { start_date: "2026-10-20", end_date: "2026-12-18" };
const G1 = { channel: "google", account_id: "1112223330" } as const;

describe("tools", () => {
  it("list_accounts lists both channels and filters", async () => {
    const all = (await tools.list_accounts({})) as { accounts: Array<{ channel: string }> };
    expect(new Set(all.accounts.map((a) => a.channel))).toEqual(new Set(["google", "meta"]));
    const meta = (await tools.list_accounts({ channel: "meta" })) as { accounts: Array<{ channel: string }> };
    expect(meta.accounts.every((a) => a.channel === "meta")).toBe(true);
  });

  it("get_performance totals equal a manual sum of the rows", async () => {
    const rows = await createSyntheticProvider().fetchRows({ channel: "google", accountId: G1.account_id, startDate: range.start_date, endDate: range.end_date });
    const manual = sumRows(rows);
    const res = (await tools.get_performance({ ...G1, ...range, group_by: "campaign" })) as { totals: typeof manual; groups: unknown[] };
    expect(res.totals).toEqual(manual);
    expect(res.groups).toHaveLength(4);
  });

  it("get_performance group_by day returns one entry per date", async () => {
    const res = (await tools.get_performance({ ...G1, start_date: "2026-11-01", end_date: "2026-11-30", group_by: "day" })) as { groups: Array<{ key: string }> };
    expect(res.groups.map((g) => g.key)).toHaveLength(30);
    expect(new Set(res.groups.map((g) => g.key)).size).toBe(30);
  });

  it("get_performance truncates beyond 500 groups", async () => {
    const big = createTools({
      listAccounts: async () => [{ channel: "google" as const, id: "1112223330", name: "stub", currency: "USD" }],
      fetchRows: async () =>
        Array.from({ length: 600 }, (_, i) => ({
          date: "2026-11-01", channel: "google" as const, account_id: "1112223330", campaign_id: `c${i}`, campaign_name: `c${i}`,
          currency: "USD", spend: 1, impressions: 10, clicks: 1, conversions: 0, conversion_value: 0,
        })),
    });
    const res = (await big.get_performance({ ...G1, ...range, group_by: "campaign" })) as { groups: unknown[]; truncated?: boolean };
    expect(res.groups).toHaveLength(500);
    expect(res.truncated).toBe(true);
  });

  it("compare_channels refuses different currencies and names both", async () => {
    await expect(
      tools.compare_channels({ google_account_id: "1112223330", meta_account_id: "2223334441", ...range }),
    ).rejects.toThrow(/USD.*EUR|EUR.*USD/);
    await expect(
      tools.compare_channels({ google_account_id: "1112223330", meta_account_id: "2223334441", ...range }),
    ).rejects.toThrow(/no conversion/i);
  });

  it("compare_channels returns per-channel CPA and ROAS plus differences for one currency", async () => {
    const res = (await tools.compare_channels({ google_account_id: "1112223330", meta_account_id: "2223334440", ...range })) as {
      currency: string;
      channels: { google: { derived: { cpa: number; roas: number } }; meta: { derived: { cpa: number; roas: number } } };
      differences: { cpa: number; roas: number };
    };
    expect(res.currency).toBe("USD");
    expect(res.channels.google.derived.cpa).toBeGreaterThan(0);
    expect(res.differences.cpa).toBeCloseTo(res.channels.meta.derived.cpa - res.channels.google.derived.cpa, 6);
    expect(res.differences.roas).toBeCloseTo(res.channels.meta.derived.roas - res.channels.google.derived.roas, 6);
  });

  it("find_anomalies returns the injected anomalies", async () => {
    for (const an of SYNTHETIC_ANOMALIES) {
      const res = (await tools.find_anomalies({ channel: an.channel, account_id: an.account_id, ...range, metric: an.metric })) as {
        anomalies: Array<{ campaign_id: string; date: string }>;
      };
      expect(res.anomalies.some((a) => a.campaign_id === an.campaign_id && a.date === an.date)).toBe(true);
    }
  });

  it("gives a readable error for an unknown account and for bad dates", async () => {
    await expect(tools.get_performance({ channel: "google", account_id: "9999999999", ...range, group_by: "day" })).rejects.toThrow(/unknown/i);
    await expect(tools.get_performance({ ...G1, start_date: "2026-02-30", end_date: "2026-03-01", group_by: "day" })).rejects.toThrow(/YYYY-MM-DD/);
  });

  it("schemas reject malformed input", () => {
    expect(schemas.get_performance.safeParse({ ...G1, start_date: "x", end_date: "y" }).success).toBe(false);
    expect(schemas.find_anomalies.safeParse({ ...G1, ...range, metric: "bogus" }).success).toBe(false);
  });

  it("list_accounts reports channels that are switched off", async () => {
    const off = createTools({ ...createSyntheticProvider(), disabled: ["google"] });
    const res = (await off.list_accounts({})) as { disabled?: string[] };
    expect(res.disabled).toEqual(["google"]);
  });
});
