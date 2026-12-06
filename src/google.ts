import type { GoogleCreds } from "./config.js";
import { request, type FetchLike } from "./http.js";
import type { Account, Provider, RowQuery } from "./provider.js";
import type { Row } from "./types.js";

export const GOOGLE_API_VERSION = "v26";
export const GOOGLE_MAX_ROWS = 100_000;
const BASE = "https://googleads.googleapis.com";

interface SearchResponse {
  results?: Array<{
    customerClient?: { id?: string | number; descriptiveName?: string; currencyCode?: string; manager?: boolean };
    customer?: { id?: string | number; descriptiveName?: string; currencyCode?: string; manager?: boolean };
    campaign?: { id?: string | number; name?: string };
    segments?: { date?: string };
    metrics?: Record<string, string | number | undefined>;
  }>;
  nextPageToken?: string;
}

const num = (v: string | number | undefined): number => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
};

export function createGoogleProvider(creds: GoogleCreds, deps: { fetch?: FetchLike; apiVersion?: string } = {}): Provider {
  const doFetch = deps.fetch ?? fetch;
  const version = deps.apiVersion ?? GOOGLE_API_VERSION;
  const secrets: Array<string | undefined> = [creds.developerToken, creds.clientSecret, creds.refreshToken];
  let token: { value: string; expiresAt: number } | undefined;

  async function accessToken(): Promise<string> {
    if (token && token.expiresAt > Date.now() + 60_000) return token.value;
    const body = new URLSearchParams({
      grant_type: "refresh_token", client_id: creds.clientId, client_secret: creds.clientSecret, refresh_token: creds.refreshToken,
    });
    const res = (await request(doFetch, "Google OAuth", "https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: body.toString(),
    }, secrets)) as { access_token?: string; expires_in?: number };
    if (!res.access_token) throw new Error("Google OAuth did not return an access token.");
    token = { value: res.access_token, expiresAt: Date.now() + (res.expires_in ?? 3600) * 1000 };
    secrets.push(res.access_token);
    return token.value;
  }

  async function headers(): Promise<Record<string, string>> {
    return {
      authorization: `Bearer ${await accessToken()}`,
      ...(creds.developerToken && { "developer-token": creds.developerToken }),
      "content-type": "application/json",
      ...(creds.loginCustomerId && { "login-customer-id": creds.loginCustomerId }),
    };
  }

  async function search(customerId: string, query: string, maxRows: number): Promise<NonNullable<SearchResponse["results"]>> {
    const out: NonNullable<SearchResponse["results"]> = [];
    const seen = new Set<string>();
    let pageToken: string | undefined;
    do {
      const page = (await request(doFetch, "Google Ads", `${BASE}/${version}/customers/${customerId}/googleAds:search`, {
        method: "POST", headers: await headers(), body: JSON.stringify({ query, ...(pageToken && { pageToken }) }),
      }, secrets)) as SearchResponse;
      out.push(...(page.results ?? []));
      if (out.length > maxRows) throw new Error(`Google Ads returned too many rows (limit ${maxRows.toLocaleString("en-US")}). Use a shorter date range.`);
      pageToken = page.nextPageToken;
      if (pageToken) {
        if (seen.has(pageToken)) throw new Error("Google Ads repeated a page token; stopping to avoid an endless loop.");
        seen.add(pageToken);
      }
    } while (pageToken);
    return out;
  }

  return {
    async listAccounts(channel) {
      if (channel && channel !== "google") return [];
      const list = (await request(doFetch, "Google Ads", `${BASE}/${version}/customers:listAccessibleCustomers`, {
        method: "GET", headers: await headers(),
      }, secrets)) as { resourceNames?: string[] };
      const accounts: Account[] = [];
      let firstError: unknown;
      if (creds.loginCustomerId) {
        // Clients reached through a manager do not appear in listAccessibleCustomers, so ask the manager for them.
        const rows = await search(
          creds.loginCustomerId,
          "SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code, customer_client.manager FROM customer_client WHERE customer_client.level <= 1",
          GOOGLE_MAX_ROWS,
        );
        for (const r of rows) {
          const c = r.customerClient;
          if (c?.id !== undefined && !c.manager && c.currencyCode) {
            accounts.push({ channel: "google", id: String(c.id), name: c.descriptiveName || `Google Ads ${c.id}`, currency: c.currencyCode });
          }
        }
        return accounts;
      }
      for (const name of list.resourceNames ?? []) {
        const id = name.replace(/^customers\//, "");
        try {
          const [row] = await search(id, "SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.manager FROM customer LIMIT 1", 1);
          const c = row?.customer;
          if (!c || c.manager || !c.currencyCode) continue; // managers have no metrics of their own
          accounts.push({ channel: "google", id, name: c.descriptiveName || `Google Ads ${id}`, currency: c.currencyCode });
        } catch (error) {
          firstError ??= error; // an unreadable account is left out, but if nothing is readable the reason is shown
        }
      }
      if (accounts.length === 0 && firstError) throw firstError;
      return accounts;
    },

    async fetchRows(q: RowQuery): Promise<Row[]> {
      const gaql =
        "SELECT customer.currency_code, campaign.id, campaign.name, segments.date, metrics.cost_micros, metrics.impressions, " +
        "metrics.clicks, metrics.conversions, metrics.conversions_value FROM campaign " +
        `WHERE segments.date BETWEEN '${q.startDate}' AND '${q.endDate}' ORDER BY segments.date`;
      const results = await search(q.accountId, gaql, GOOGLE_MAX_ROWS);
      return results.map((r) => ({
        date: r.segments?.date ?? "",
        channel: "google" as const,
        account_id: q.accountId,
        campaign_id: String(r.campaign?.id ?? ""),
        campaign_name: r.campaign?.name ?? "",
        currency: r.customer?.currencyCode ?? "",
        spend: num(r.metrics?.costMicros) / 1_000_000,
        impressions: num(r.metrics?.impressions),
        clicks: num(r.metrics?.clicks),
        conversions: num(r.metrics?.conversions),
        conversion_value: num(r.metrics?.conversionsValue),
      }));
    },
  };
}
