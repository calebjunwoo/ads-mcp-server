import { z } from "zod";
import { findAnomalies } from "./anomalies.js";
import { derive, sumRows } from "./metrics.js";
import type { Provider } from "./provider.js";
import type { Channel, Row } from "./types.js";
import { assertDateRange, normalizeAccountId } from "./validate.js";

export const MAX_GROUPS = 500;

const channel = z.enum(["google", "meta"]);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Dates must be in YYYY-MM-DD format.").describe("YYYY-MM-DD");
const accountId = z.string().describe("Account id; dashes and an act_ prefix are accepted");

export const schemas = {
  list_accounts: z.object({ channel: channel.optional() }),
  get_performance: z.object({
    channel, account_id: accountId, start_date: date, end_date: date,
    group_by: z.enum(["campaign", "day"]).default("campaign"),
  }),
  compare_channels: z.object({ google_account_id: accountId, meta_account_id: accountId, start_date: date, end_date: date }),
  find_anomalies: z.object({
    channel, account_id: accountId, start_date: date, end_date: date,
    metric: z.enum(["spend", "cpa", "roas", "ctr"]),
    sensitivity: z.number().positive().max(20).optional(),
  }),
};

type Result = Record<string, unknown>;

export function createTools(provider: Provider) {
  async function load(ch: Channel, rawId: string, start: string, end: string): Promise<{ id: string; rows: Row[]; currency: string }> {
    assertDateRange(start, end);
    const id = normalizeAccountId(ch, rawId);
    const accounts = await provider.listAccounts(ch);
    const account = accounts.find((a) => a.id === id);
    if (!account) throw new Error(`Unknown ${ch} account ${id}. Call list_accounts to see what is available.`);
    const rows = await provider.fetchRows({ channel: ch, accountId: id, startDate: start, endDate: end });
    return { id, rows, currency: account.currency };
  }

  return {
    async list_accounts(input: z.input<typeof schemas.list_accounts>): Promise<Result> {
      const { channel: ch } = schemas.list_accounts.parse(input);
      const { accounts, errors } = provider.listAccountsPartial
        ? await provider.listAccountsPartial(ch)
        : { accounts: await provider.listAccounts(ch), errors: [] };
      const off = (provider.disabled ?? []).filter((c) => !ch || c === ch);
      return { accounts, ...(errors.length ? { errors } : {}), ...(off.length ? { disabled: off, note: `Not configured: ${off.join(", ")}.` } : {}) };
    },

    async get_performance(input: z.input<typeof schemas.get_performance>): Promise<Result> {
      const i = schemas.get_performance.parse(input);
      const { id, rows, currency } = await load(i.channel, i.account_id, i.start_date, i.end_date);
      const groups = new Map<string, { name: string; rows: Row[] }>();
      for (const r of rows) {
        const key = i.group_by === "day" ? r.date : r.campaign_id;
        const g = groups.get(key) ?? { name: i.group_by === "day" ? r.date : r.campaign_name, rows: [] };
        g.rows.push(r);
        groups.set(key, g);
      }
      const all = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
      const shown = all.slice(0, MAX_GROUPS).map(([key, g]) => {
        const totals = sumRows(g.rows);
        return { key, name: g.name, totals, derived: derive(totals) };
      });
      const totals = sumRows(rows);
      return {
        channel: i.channel, account_id: id, currency, start_date: i.start_date, end_date: i.end_date, group_by: i.group_by,
        totals, derived: derive(totals), groups: shown, ...(all.length > MAX_GROUPS ? { truncated: true } : {}),
      };
    },

    async compare_channels(input: z.input<typeof schemas.compare_channels>): Promise<Result> {
      const i = schemas.compare_channels.parse(input);
      const g = await load("google", i.google_account_id, i.start_date, i.end_date);
      const m = await load("meta", i.meta_account_id, i.start_date, i.end_date);
      if (g.currency !== m.currency) {
        throw new Error(
          `Cannot compare: the Google account is in ${g.currency} and the Meta account is in ${m.currency}. This server does no conversion between currencies, so choose two accounts with the same currency.`,
        );
      }
      const gt = sumRows(g.rows);
      const mt = sumRows(m.rows);
      const gd = derive(gt);
      const md = derive(mt);
      const diff = (a: number | null, b: number | null) => (a === null || b === null ? null : b - a);
      return {
        currency: g.currency, start_date: i.start_date, end_date: i.end_date,
        channels: { google: { account_id: g.id, totals: gt, derived: gd }, meta: { account_id: m.id, totals: mt, derived: md } },
        differences: { cpa: diff(gd.cpa, md.cpa), roas: diff(gd.roas, md.roas), note: "meta minus google" },
      };
    },

    async find_anomalies(input: z.input<typeof schemas.find_anomalies>): Promise<Result> {
      const i = schemas.find_anomalies.parse(input);
      const { id, rows, currency } = await load(i.channel, i.account_id, i.start_date, i.end_date);
      const { anomalies, skipped } = findAnomalies(rows, { metric: i.metric, sensitivity: i.sensitivity });
      return { channel: i.channel, account_id: id, currency, metric: i.metric, anomalies, skipped };
    },
  };
}
