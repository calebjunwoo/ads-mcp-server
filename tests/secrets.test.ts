import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { createLiveProvider } from "../src/live.js";
import { buildServer } from "../src/server.js";
import { fakeFetch, oauthOk } from "./helpers.js";
import { liveConfig } from "./live-helpers.js";

const SECRETS = ["dev-token-xyz", "csecret", "refresh-xyz", "meta-token-abc", "meta-app-secret"];
const GOOGLE_ACCESS_TOKEN = "access-token-1"; // minted by the fake OAuth endpoint, so only exists in Google calls
const echoAll = `rejected ${[...SECRETS, GOOGLE_ACCESS_TOKEN].join(" | ")}`;

async function callThroughServer(fetchImpl: typeof fetch, name: string, args: Record<string, unknown>): Promise<string> {
  const server = buildServer(createLiveProvider(liveConfig, { fetch: fetchImpl }));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const res = await client.callTool({ name, arguments: args });
  await client.close();
  return JSON.stringify(res);
}

describe("secret hygiene", () => {
  it("never leaks credentials when Google echoes them in an error", async () => {
    const { fetch } = fakeFetch(oauthOk, () => ({ status: 401, body: { error: { message: echoAll } } }));
    const out = await callThroughServer(fetch, "get_performance", { channel: "google", account_id: "1112223330", start_date: "2026-11-01", end_date: "2026-11-02" });
    expect(out).toContain("401");
    for (const s of [...SECRETS, GOOGLE_ACCESS_TOKEN]) expect(out).not.toContain(s);
  });

  it("never leaks credentials when Meta echoes them in an error", async () => {
    const { fetch } = fakeFetch(() => ({ status: 400, body: { error: { message: echoAll } } }));
    const out = await callThroughServer(fetch, "get_performance", { channel: "meta", account_id: "2223334440", start_date: "2026-11-01", end_date: "2026-11-02" });
    expect(out).toContain("400");
    for (const s of SECRETS) expect(out).not.toContain(s);
  });

  it("never leaks credentials when the OAuth token call fails with a plain-text body", async () => {
    const fetchImpl = (async () => new Response(`bad request refresh-xyz csecret`, { status: 400 })) as typeof fetch;
    const out = await callThroughServer(fetchImpl, "list_accounts", { channel: "google" });
    for (const s of SECRETS) expect(out).not.toContain(s);
  });

  it("reports a disabled channel clearly", async () => {
    const { fetch } = fakeFetch();
    const server = buildServer(createLiveProvider({ ...liveConfig, google: undefined, disabled: ["google"] }, { fetch }));
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "t", version: "0" });
    await Promise.all([server.connect(a), client.connect(b)]);
    const res = JSON.stringify(await client.callTool({ name: "get_performance", arguments: { channel: "google", account_id: "1112223330", start_date: "2026-11-01", end_date: "2026-11-02" } }));
    expect(res).toMatch(/not configured/i);
  });

  it("does not leak half a token when the error body is cut at 300 characters", async () => {
    const { fetch } = fakeFetch(() => ({ status: 400, body: { error: { message: "x".repeat(296) + "meta-token-abc and more" } } }));
    const out = await callThroughServer(fetch, "get_performance", { channel: "meta", account_id: "2223334440", start_date: "2026-11-01", end_date: "2026-11-02" });
    expect(out).not.toContain("xxxxmeta");
    expect(out).not.toContain("meta-token-abc");
  });
});
