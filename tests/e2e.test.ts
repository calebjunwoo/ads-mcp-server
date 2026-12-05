import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SYNTHETIC_ANOMALIES } from "../src/synthetic.js";

let client: Client;

beforeAll(async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["dist/index.js"],
    env: { PATH: process.env.PATH ?? "", ADS_PROVIDER: "synthetic" },
  });
  client = new Client({ name: "e2e", version: "0.0.0" });
  await client.connect(transport);
});

afterAll(async () => {
  await client.close();
});

const text = (res: unknown) => JSON.parse(((res as { content: Array<{ text: string }> }).content[0]!).text);

describe("stdio server", () => {
  it("lists exactly the four tools and says they are read-only", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["compare_channels", "find_anomalies", "get_performance", "list_accounts"]);
    for (const t of tools) expect(t.description).toMatch(/read-only/i);
  });

  it("find_anomalies over stdio returns the injected anomalies", async () => {
    const an = SYNTHETIC_ANOMALIES[0]!;
    const res = await client.callTool({
      name: "find_anomalies",
      arguments: { channel: an.channel, account_id: an.account_id, start_date: "2026-10-20", end_date: "2026-12-18", metric: an.metric },
    });
    const body = text(res);
    expect(body.anomalies.some((a: { campaign_id: string; date: string }) => a.campaign_id === an.campaign_id && a.date === an.date)).toBe(true);
  });

  it("returns a tool error, not a crash, for bad input", async () => {
    const res = await client.callTool({
      name: "get_performance",
      arguments: { channel: "google", account_id: "9999999999", start_date: "2026-11-01", end_date: "2026-11-05" },
    });
    expect((res as { isError?: boolean }).isError).toBe(true);
    expect(JSON.stringify(res)).toMatch(/unknown/i);
  });
});
