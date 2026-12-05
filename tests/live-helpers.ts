import type { Config } from "../src/config.js";
import { fakeFetch, fixture, oauthOk, type Recorded } from "./helpers.js";

export const liveConfig: Config = {
  provider: "live",
  disabled: [],
  google: { developerToken: "dev-token-xyz", clientId: "cid", clientSecret: "csecret", refreshToken: "refresh-xyz" },
  meta: { accessToken: "meta-token-abc", appSecret: "meta-app-secret", conversionAction: "purchase" },
};

/** Serves the documented fixtures for every endpoint the live provider is allowed to use. */
export function liveFetch() {
  let gPage = 0;
  let mPage = 0;
  return fakeFetch(
    oauthOk,
    (r) => (r.url.endsWith("customers:listAccessibleCustomers") ? { body: { resourceNames: ["customers/1112223330"] } } : undefined),
    (r) => {
      if (!r.url.endsWith("googleAds:search")) return undefined;
      const query = (JSON.parse(r.body ?? "{}") as { query?: string }).query ?? "";
      if (query.includes("FROM customer")) {
        return { body: { results: [{ customer: { id: "1112223330", descriptiveName: "Demo Google", currencyCode: "USD", manager: false } }] } };
      }
      const pages = [fixture("google-search-page1.json"), fixture("google-search-page2.json")];
      return { body: pages[Math.min(gPage++, 1)] };
    },
    (r) => (r.url.includes("/me/adaccounts") ? { body: fixture("meta-adaccounts.json") } : undefined),
    (r) => {
      if (!r.url.includes("/insights")) return undefined;
      const pages = [fixture("meta-insights-page1.json"), fixture("meta-insights-page2.json")];
      return { body: pages[Math.min(mPage++, 1)] };
    },
  );
}

export type { Recorded };
