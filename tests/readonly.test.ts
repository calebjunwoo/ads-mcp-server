import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createLiveProvider } from "../src/live.js";
import { createTools } from "../src/tools.js";
import { liveConfig, liveFetch } from "./live-helpers.js";

const range = { start_date: "2026-11-01", end_date: "2026-11-02" };

describe("read-only proof", () => {
  it("every request made by all four tools is on the allow-list", async () => {
    const { fetch, calls } = liveFetch();
    const tools = createTools(createLiveProvider(liveConfig, { fetch }));
    await tools.list_accounts({});
    await tools.get_performance({ channel: "google", account_id: "1112223330", ...range, group_by: "campaign" });
    await tools.get_performance({ channel: "meta", account_id: "2223334440", ...range, group_by: "day" });
    await tools.compare_channels({ google_account_id: "1112223330", meta_account_id: "2223334440", ...range });
    await tools.find_anomalies({ channel: "meta", account_id: "2223334440", ...range, metric: "spend" });

    expect(calls.length).toBeGreaterThan(5);
    for (const c of calls) {
      const googleSearch = c.method === "POST" && /^https:\/\/googleads\.googleapis\.com\/v\d+(\.\d+)?\/customers\/\d+\/googleAds:search$/.test(c.url);
      const googleList = c.method === "GET" && /^https:\/\/googleads\.googleapis\.com\/v\d+(\.\d+)?\/customers:listAccessibleCustomers$/.test(c.url);
      const oauth = c.method === "POST" && c.url === "https://oauth2.googleapis.com/token";
      const meta = c.method === "GET" && c.url.startsWith("https://graph.facebook.com/");
      expect(googleSearch || googleList || oauth || meta, `${c.method} ${c.url}`).toBe(true);
      expect(c.url).not.toContain(":mutate");
    }
  });

  it("the source contains no mutation endpoints or write methods", () => {
    const dir = join(import.meta.dirname, "..", "src");
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(8);
    for (const f of files) {
      const text = readFileSync(join(dir, f), "utf8");
      expect(text, f).not.toContain(":mutate");
      expect(text, f).not.toMatch(/method:\s*["'](PUT|DELETE|PATCH)["']/);
      expect(text, f).not.toMatch(/["'](PUT|DELETE|PATCH)["']/);
    }
    expect(readFileSync(join(dir, "meta.ts"), "utf8")).not.toMatch(/method:\s*["']POST["']/);
  });
});
