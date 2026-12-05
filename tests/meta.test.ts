import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createMetaProvider } from "../src/meta.js";
import { fakeFetch, fixture } from "./helpers.js";

const creds = { accessToken: "meta-token-abc", appSecret: "meta-app-secret", conversionAction: "purchase" };
const q = { channel: "meta" as const, accountId: "2223334440", startDate: "2026-11-01", endDate: "2026-11-02" };

const insights = (...pages: unknown[]) => {
  let i = 0;
  return (req: { url: string }) => (req.url.includes("/insights") ? { body: pages[Math.min(i++, pages.length - 1)] } : undefined);
};

describe("meta adapter", () => {
  it("merges pages and maps the purchase action by default", async () => {
    const { fetch } = fakeFetch(insights(fixture("meta-insights-page1.json"), fixture("meta-insights-page2.json")));
    const rows = await createMetaProvider(creds, { fetch }).fetchRows(q);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      date: "2026-11-01", channel: "meta", account_id: "2223334440", campaign_id: "6001", campaign_name: "Prospecting Lookalike",
      currency: "USD", spend: 123.45, impressions: 11000, clicks: 130, conversions: 3, conversion_value: 240.5,
    });
    expect(rows[1]).toMatchObject({ date: "2026-11-02", conversions: 0, conversion_value: 0 });
  });

  it("switches the conversion action when configured", async () => {
    const { fetch } = fakeFetch(insights(fixture("meta-insights-page1.json"), fixture("meta-insights-page2.json")));
    const rows = await createMetaProvider({ ...creds, conversionAction: "lead" }, { fetch }).fetchRows(q);
    expect(rows[0]).toMatchObject({ conversions: 9, conversion_value: 90 });
  });

  it("refuses to follow paging.next to another host and never requests it", async () => {
    const evil = { data: [], paging: { next: "https://evil.example.com/steal?after=x" } };
    const { fetch, calls } = fakeFetch(insights(evil));
    await expect(createMetaProvider(creds, { fetch }).fetchRows(q)).rejects.toThrow(/graph\.facebook\.com/);
    expect(calls.some((c) => c.url.includes("evil.example.com"))).toBe(false);
  });

  it("refuses a non-https paging.next on the right host", async () => {
    const plain = { data: [], paging: { next: "http://graph.facebook.com/v25.0/x/insights?after=1" } };
    const { fetch } = fakeFetch(insights(plain));
    await expect(createMetaProvider(creds, { fetch }).fetchRows(q)).rejects.toThrow(/graph\.facebook\.com/);
  });

  it("sends only GET requests, with appsecret_proof, and the token only in the Authorization header", async () => {
    const { fetch, calls } = fakeFetch(
      insights(fixture("meta-insights-page1.json"), fixture("meta-insights-page2.json")),
      (req) => (req.url.includes("/me/adaccounts") ? { body: fixture("meta-adaccounts.json") } : undefined),
    );
    const p = createMetaProvider(creds, { fetch });
    await p.fetchRows(q);
    await p.listAccounts();
    expect(calls.length).toBeGreaterThanOrEqual(3);
    const proof = createHmac("sha256", "meta-app-secret").update("meta-token-abc").digest("hex");
    for (const c of calls) {
      expect(c.method).toBe("GET");
      expect(c.body).toBeUndefined();
      expect(c.url).toContain(`appsecret_proof=${proof}`);
      expect(c.url).not.toContain("meta-token-abc");
      expect(c.url).not.toContain("meta-app-secret");
      expect(c.headers["authorization"]).toBe("Bearer meta-token-abc");
    }
  });

  it("asks for campaign-level daily insights for the date range", async () => {
    const { fetch, calls } = fakeFetch(insights(fixture("meta-insights-page2.json")));
    await createMetaProvider(creds, { fetch }).fetchRows(q);
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe("/v25.0/act_2223334440/insights");
    expect(url.searchParams.get("level")).toBe("campaign");
    expect(url.searchParams.get("time_increment")).toBe("1");
    expect(JSON.parse(url.searchParams.get("time_range")!)).toEqual({ since: "2026-11-01", until: "2026-11-02" });
  });

  it("lists ad accounts from me/adaccounts with currency", async () => {
    const { fetch } = fakeFetch((req) => (req.url.includes("/me/adaccounts") ? { body: fixture("meta-adaccounts.json") } : undefined));
    const accounts = await createMetaProvider(creds, { fetch }).listAccounts();
    expect(accounts).toEqual([
      { channel: "meta", id: "2223334440", name: "Demo Meta Account", currency: "USD" },
      { channel: "meta", id: "2223334441", name: "Demo Meta Account EUR", currency: "EUR" },
    ]);
  });

  it("errors on more than 10,000 rows", async () => {
    const row = { date_start: "2026-11-01", account_currency: "USD", campaign_id: "1", campaign_name: "n", spend: "1", impressions: "1", clicks: "1" };
    let n = 0;
    const { fetch } = fakeFetch((req) =>
      req.url.includes("/insights")
        ? { body: { data: Array.from({ length: 6000 }, () => row), paging: { next: `https://graph.facebook.com/v25.0/act_2223334440/insights?after=c${n++}` } } }
        : undefined,
    );
    await expect(createMetaProvider(creds, { fetch }).fetchRows(q)).rejects.toThrow(/10,000/);
  });

  it("throws a readable error without secrets on a non-OK response", async () => {
    const { fetch } = fakeFetch(() => ({ status: 400, body: { error: { message: "Invalid token meta-token-abc / meta-app-secret" } } }));
    const err = await createMetaProvider(creds, { fetch }).fetchRows(q).catch((e: Error) => e);
    expect((err as Error).message).toMatch(/400/);
    expect((err as Error).message).not.toContain("meta-token-abc");
    expect((err as Error).message).not.toContain("meta-app-secret");
  });

  it("does not list Meta accounts when Google is asked for", async () => {
    const { fetch, calls } = fakeFetch();
    expect(await createMetaProvider(creds, { fetch }).listAccounts("google")).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("strips an access_token from a paging.next link before following it", async () => {
    const withToken = { data: [], paging: { next: "https://graph.facebook.com/v25.0/act_2223334440/insights?after=c2&access_token=meta-token-abc" } };
    const { fetch, calls } = fakeFetch(insights(withToken, fixture("meta-insights-page2.json")));
    await createMetaProvider(creds, { fetch }).fetchRows(q);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.url).not.toContain("meta-token-abc");
    expect(calls[1]!.url).not.toContain("access_token");
  });
});
