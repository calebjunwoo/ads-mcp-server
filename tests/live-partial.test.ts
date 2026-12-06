import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { createLiveProvider } from "../src/live.js";
import { buildServer } from "../src/server.js";
import { fakeFetch, oauthOk } from "./helpers.js";
import { liveConfig } from "./live-helpers.js";

const googleOk = [
  oauthOk,
  (r: { url: string }) => (r.url.endsWith("customers:listAccessibleCustomers") ? { body: { resourceNames: ["customers/1112223330"] } } : undefined),
  (r: { url: string }) =>
    r.url.endsWith("googleAds:search")
      ? { body: { results: [{ customer: { id: "1112223330", descriptiveName: "Demo Google", currencyCode: "USD", manager: false } }] } }
      : undefined,
];
const metaExpired = (r: { url: string }) => (r.url.includes("/me/adaccounts") ? { status: 401, body: { error: { message: "Session has expired" } } } : undefined);
const googleDown = (r: { url: string }) =>
  r.url.includes("oauth2.googleapis.com") ? { status: 400, body: { error: "invalid_grant" } } : undefined;

async function listAll(fetchImpl: typeof fetch) {
  const server = buildServer(createLiveProvider(liveConfig, { fetch: fetchImpl }));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const res = await client.callTool({ name: "list_accounts", arguments: {} });
  await client.close();
  const text = (res.content as Array<{ text: string }>)[0]!.text;
  return { isError: Boolean(res.isError), text };
}

describe("list_accounts when one channel fails", () => {
  it("still lists the working channel and reports the failed one", async () => {
    const { fetch } = fakeFetch(...googleOk, metaExpired);
    const out = await listAll(fetch);
    expect(out.isError).toBe(false);
    const body = JSON.parse(out.text) as { accounts: Array<{ channel: string }>; errors?: Array<{ channel: string; message: string }> };
    expect(body.accounts.map((a) => a.channel)).toEqual(["google"]);
    expect(body.errors).toHaveLength(1);
    expect(body.errors![0]!.channel).toBe("meta");
    expect(body.errors![0]!.message).toContain("401");
  });

  it("is an error when every channel fails", async () => {
    const { fetch } = fakeFetch(googleDown, metaExpired);
    const out = await listAll(fetch);
    expect(out.isError).toBe(true);
  });
});
