import { describe, expect, it } from "vitest";
import { createGoogleProvider } from "../src/google.js";
import { fakeFetch, fixture, oauthOk } from "./helpers.js";

const creds = { developerToken: "dev-token-xyz", clientId: "cid", clientSecret: "csecret", refreshToken: "refresh-xyz" };
const q = { channel: "google" as const, accountId: "1112223330", startDate: "2026-11-01", endDate: "2026-11-02" };

const searchPages = (...pages: unknown[]) => {
  let i = 0;
  return (req: { url: string }) => (req.url.endsWith("googleAds:search") ? { body: pages[Math.min(i++, pages.length - 1)] } : undefined);
};

describe("google adapter", () => {
  it("merges two pages and converts cost_micros to currency units", async () => {
    const { fetch } = fakeFetch(oauthOk, searchPages(fixture("google-search-page1.json"), fixture("google-search-page2.json")));
    const rows = await createGoogleProvider(creds, { fetch }).fetchRows(q);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual({
      date: "2026-11-01", channel: "google", account_id: "1112223330", campaign_id: "111000001", campaign_name: "Brand Search",
      currency: "USD", spend: 2.5, impressions: 1200, clicks: 80, conversions: 4, conversion_value: 360.5,
    });
    expect(rows[2]!.date).toBe("2026-11-02");
  });

  it("omits the developer-token header when no developer token is configured", async () => {
    const { fetch, calls } = fakeFetch(oauthOk, searchPages(fixture("google-search-page2.json")));
    const noToken = { clientId: creds.clientId, clientSecret: creds.clientSecret, refreshToken: creds.refreshToken };
    await createGoogleProvider(noToken, { fetch }).fetchRows(q);
    const search = calls.find((c) => c.url.endsWith("googleAds:search"))!;
    expect(search.headers["developer-token"]).toBeUndefined();
    expect(search.headers["authorization"]).toBe("Bearer access-token-1");
  });

  it("sends a POST to googleAds:search with the developer token and an access token", async () => {
    const { fetch, calls } = fakeFetch(oauthOk, searchPages(fixture("google-search-page2.json")));
    await createGoogleProvider({ ...creds, loginCustomerId: "9998887770" }, { fetch }).fetchRows(q);
    const search = calls.find((c) => c.url.endsWith("googleAds:search"))!;
    expect(search.method).toBe("POST");
    expect(search.url).toContain("/customers/1112223330/");
    expect(search.headers["developer-token"]).toBe("dev-token-xyz");
    expect(search.headers["login-customer-id"]).toBe("9998887770");
    expect(search.headers["authorization"]).toBe("Bearer access-token-1");
    expect(JSON.parse(search.body!).query).toMatch(/BETWEEN '2026-11-01' AND '2026-11-02'/);
  });

  it("throws when a page token repeats instead of looping forever", async () => {
    const looping = { results: [], nextPageToken: "same" };
    const { fetch } = fakeFetch(oauthOk, searchPages(looping, looping));
    await expect(createGoogleProvider(creds, { fetch }).fetchRows(q)).rejects.toThrow(/page token/i);
  });

  it("throws a readable error on a non-OK response, without the secrets", async () => {
    const { fetch } = fakeFetch(oauthOk, (req) =>
      req.url.endsWith("googleAds:search") ? { status: 403, body: { error: { message: "denied for dev-token-xyz and access-token-1" } } } : undefined,
    );
    const err = await createGoogleProvider(creds, { fetch }).fetchRows(q).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/403/);
    for (const secret of ["dev-token-xyz", "access-token-1", "refresh-xyz", "csecret"]) expect((err as Error).message).not.toContain(secret);
  });

  it("stops at the row cap with an error", async () => {
    const row = { customer: { currencyCode: "USD" }, campaign: { id: "1", name: "n" }, segments: { date: "2026-11-01" }, metrics: {} };
    const page = { results: Array.from({ length: 60_000 }, () => row), nextPageToken: "t" };
    let n = 0;
    const { fetch } = fakeFetch(oauthOk, (req) => (req.url.endsWith("googleAds:search") ? { body: { ...page, nextPageToken: `t${n++}` } } : undefined));
    await expect(createGoogleProvider(creds, { fetch }).fetchRows(q)).rejects.toThrow(/100,000|too many rows/i);
  });

  it("lists accessible customers with their currency and skips managers", async () => {
    const { fetch, calls } = fakeFetch(
      oauthOk,
      (req) => (req.url.endsWith("customers:listAccessibleCustomers") ? { body: fixture("google-customers.json") } : undefined),
      (req) => {
        if (!req.url.endsWith("googleAds:search")) return undefined;
        const manager = req.url.includes("1112223399");
        const id = manager ? "1112223399" : "1112223330";
        return { body: { results: [{ customer: { id, descriptiveName: "Demo", currencyCode: "EUR", manager } }] } };
      },
    );
    const accounts = await createGoogleProvider(creds, { fetch }).listAccounts();
    expect(accounts).toEqual([{ channel: "google", id: "1112223330", name: "Demo", currency: "EUR" }]);
    expect(calls.find((c) => c.url.endsWith("listAccessibleCustomers"))!.method).toBe("GET");
  });

  it("does not list Google accounts when Meta is asked for", async () => {
    const { fetch, calls } = fakeFetch(oauthOk);
    expect(await createGoogleProvider(creds, { fetch }).listAccounts("meta")).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("lists client accounts reached through a manager login", async () => {
    const { fetch, calls } = fakeFetch(
      oauthOk,
      (req) => (req.url.endsWith("customers:listAccessibleCustomers") ? { body: { resourceNames: ["customers/9998887770"] } } : undefined),
      (req) => {
        if (!req.url.endsWith("googleAds:search")) return undefined;
        const query = (JSON.parse(req.body!) as { query: string }).query;
        if (query.includes("FROM customer_client")) {
          return { body: { results: [
            { customerClient: { id: "9998887770", descriptiveName: "MCC", currencyCode: "USD", manager: true } },
            { customerClient: { id: "1112223330", descriptiveName: "Client A", currencyCode: "USD", manager: false } },
          ] } };
        }
        return { body: { results: [{ customer: { id: "9998887770", currencyCode: "USD", manager: true } }] } };
      },
    );
    const accounts = await createGoogleProvider({ ...creds, loginCustomerId: "9998887770" }, { fetch }).listAccounts();
    expect(accounts).toEqual([{ channel: "google", id: "1112223330", name: "Client A", currency: "USD" }]);
    expect(calls.every((c) => c.method === "GET" || c.url.endsWith("googleAds:search") || c.url.includes("oauth2"))).toBe(true);
  });

  it("surfaces the upstream error when every account lookup fails", async () => {
    const { fetch } = fakeFetch(
      oauthOk,
      (req) => (req.url.endsWith("listAccessibleCustomers") ? { body: { resourceNames: ["customers/1112223330"] } } : undefined),
      (req) => (req.url.endsWith("googleAds:search") ? { status: 403, body: { error: { message: "developer token not approved" } } } : undefined),
    );
    await expect(createGoogleProvider(creds, { fetch }).listAccounts()).rejects.toThrow(/403.*not approved/);
  });
});
