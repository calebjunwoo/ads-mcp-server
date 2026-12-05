import { createHmac } from "node:crypto";
import type { MetaCreds } from "./config.js";
import { request, type FetchLike } from "./http.js";
import type { Account, Provider, RowQuery } from "./provider.js";
import type { Row } from "./types.js";

export const META_API_VERSION = "v25.0";
export const META_MAX_ROWS = 10_000;
const HOST = "graph.facebook.com";
const BASE = `https://${HOST}`;

interface ActionEntry {
  action_type?: string;
  value?: string | number;
}

interface InsightRow {
  date_start?: string;
  account_currency?: string;
  campaign_id?: string;
  campaign_name?: string;
  spend?: string | number;
  impressions?: string | number;
  clicks?: string | number;
  actions?: ActionEntry[];
  action_values?: ActionEntry[];
}

interface Page<T> {
  data?: T[];
  paging?: { next?: string };
}

const num = (v: string | number | undefined): number => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
};

const sumAction = (entries: ActionEntry[] | undefined, type: string): number =>
  (entries ?? []).filter((e) => e.action_type === type).reduce((s, e) => s + num(e.value), 0);

export function createMetaProvider(creds: MetaCreds, deps: { fetch?: FetchLike; conversionAction?: string; apiVersion?: string } = {}): Provider {
  const doFetch = deps.fetch ?? fetch;
  const version = deps.apiVersion ?? META_API_VERSION;
  const action = deps.conversionAction ?? creds.conversionAction;
  const secrets = [creds.accessToken, creds.appSecret];
  const proof = createHmac("sha256", creds.appSecret).update(creds.accessToken).digest("hex");

  /** GET only. The token goes in the Authorization header, never in a URL. */
  async function get<T>(url: URL): Promise<Page<T>> {
    if (url.protocol !== "https:" || url.hostname !== HOST) throw new Error(`Refusing to request a host other than ${HOST}.`);
    url.searchParams.delete("access_token"); // a next-page link must never carry the token in its URL
    if (!url.searchParams.has("appsecret_proof")) url.searchParams.set("appsecret_proof", proof);
    return (await request(doFetch, "Meta Ads", url.toString(), {
      method: "GET", headers: { authorization: `Bearer ${creds.accessToken}` },
    }, secrets)) as Page<T>;
  }

  async function paged<T>(first: URL, maxRows: number): Promise<T[]> {
    const out: T[] = [];
    const seen = new Set<string>();
    let url: URL | undefined = first;
    while (url) {
      const page: Page<T> = await get<T>(url);
      out.push(...(page.data ?? []));
      if (out.length > maxRows) throw new Error(`Meta Ads returned too many rows (limit ${maxRows.toLocaleString("en-US")}). Use a shorter date range.`);
      const next = page.paging?.next;
      if (!next) break;
      let parsed: URL;
      try {
        parsed = new URL(next);
      } catch {
        throw new Error(`Meta Ads returned an invalid next-page link; only ${HOST} links are followed.`);
      }
      if (parsed.protocol !== "https:" || parsed.hostname !== HOST) throw new Error(`Meta Ads returned a next-page link outside ${HOST}; not following it.`);
      if (seen.has(parsed.toString())) throw new Error("Meta Ads repeated a next-page link; stopping to avoid an endless loop.");
      seen.add(parsed.toString());
      url = parsed;
    }
    return out;
  }

  return {
    async listAccounts(channel): Promise<Account[]> {
      if (channel && channel !== "meta") return [];
      const url = new URL(`${BASE}/${version}/me/adaccounts`);
      url.searchParams.set("fields", "account_id,name,currency");
      url.searchParams.set("limit", "100");
      const rows = await paged<{ account_id?: string; id?: string; name?: string; currency?: string }>(url, 1000);
      return rows
        .map((a) => ({ id: a.account_id ?? a.id?.replace(/^act_/, ""), name: a.name, currency: a.currency }))
        .filter((a): a is { id: string; name: string | undefined; currency: string } => Boolean(a.id && a.currency))
        .map((a) => ({ channel: "meta" as const, id: a.id, name: a.name || `Meta Ads ${a.id}`, currency: a.currency }));
    },

    async fetchRows(q: RowQuery): Promise<Row[]> {
      const url = new URL(`${BASE}/${version}/act_${q.accountId}/insights`);
      url.searchParams.set("level", "campaign");
      url.searchParams.set("time_increment", "1");
      url.searchParams.set("time_range", JSON.stringify({ since: q.startDate, until: q.endDate }));
      url.searchParams.set("fields", "campaign_id,campaign_name,spend,impressions,clicks,actions,action_values,account_currency");
      url.searchParams.set("limit", "500");
      const rows = await paged<InsightRow>(url, META_MAX_ROWS);
      return rows.map((r) => ({
        date: r.date_start ?? "",
        channel: "meta" as const,
        account_id: q.accountId,
        campaign_id: r.campaign_id ?? "",
        campaign_name: r.campaign_name ?? "",
        currency: r.account_currency ?? "",
        spend: num(r.spend),
        impressions: num(r.impressions),
        clicks: num(r.clicks),
        conversions: sumAction(r.actions, action),
        conversion_value: sumAction(r.action_values, action),
      }));
    },
  };
}
