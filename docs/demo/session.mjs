// Runs a real MCP session against the built server (synthetic data) and writes the lines the demo GIF shows.
// Usage: npm run build && node docs/demo/session.mjs docs/demo/transcript.json
import { writeFileSync } from "node:fs";
import process from "node:process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const out = process.argv[2] ?? "docs/demo/transcript.json";
const client = new Client({ name: "demo", version: "0.0.0" });
await client.connect(new StdioClientTransport({
  command: process.execPath, args: ["dist/index.js"], env: { PATH: process.env.PATH ?? "", ADS_PROVIDER: "synthetic" },
}));

const call = async (name, args) => JSON.parse((await client.callTool({ name, arguments: args })).content[0].text);
const lines = [];
const say = (kind, text) => lines.push({ kind, text });

say("cmd", "$ node dist/index.js        # ADS_PROVIDER=synthetic, no ad account is contacted");
say("note", "");

say("call", "list_accounts  channel=meta");
const accounts = await call("list_accounts", { channel: "meta" });
for (const a of accounts.accounts) say("out", `  ${a.channel}  ${a.id}  ${a.name}`);
say("note", "");

const win = { start_date: "2026-11-01", end_date: "2026-11-30" };
say("call", "find_anomalies  meta 2223334440  2026-11-01..2026-11-30  metric=cpa");
const an = await call("find_anomalies", { channel: "meta", account_id: "2223334440", ...win, metric: "cpa" });
for (const a of an.anomalies.slice(0, 3)) {
  say("out", `  ${a.date}  ${a.campaign_name}: CPA ${a.observed.toFixed(2)} vs usual ${a.expected.toFixed(2)}  (score ${a.score.toFixed(1)})`);
}
say("note", "");

say("call", "compare_channels  google 1112223330 vs meta 2223334440  2026-11-01..2026-11-30");
const cmp = await call("compare_channels", { google_account_id: "1112223330", meta_account_id: "2223334440", ...win });
const f = (x) => (x === null ? "n/a" : x.toFixed(2));
say("out", `  google  CPA ${f(cmp.channels.google.derived.cpa)}  ROAS ${f(cmp.channels.google.derived.roas)}   (${cmp.currency})`);
say("out", `  meta    CPA ${f(cmp.channels.meta.derived.cpa)}  ROAS ${f(cmp.channels.meta.derived.roas)}`);
say("note", "");

say("call", "compare_channels  google 1112223330 vs meta 2223334441  (EUR)");
const bad = await client.callTool({ name: "compare_channels", arguments: { google_account_id: "1112223330", meta_account_id: "2223334441", ...win } });
say("err", `  error: ${bad.content[0].text.split(". ")[0]}.`);
await client.close();
writeFileSync(out, JSON.stringify(lines, null, 2));
process.stdout.write(`wrote ${lines.length} lines to ${out}\n`);
