/* global console */
// Runs the built server against real ad accounts and prints a short report.
// Read-only: it only calls list_accounts, get_performance and find_anomalies.
// Usage: npm run build && ADS_PROVIDER=live META_ACCESS_TOKEN=... META_APP_SECRET=... node scripts/live-check.mjs
// Set LIVE_DAYS=365 to look further back (default 30).
// Prints account ids, names and totals. It never prints credentials.
import process from "node:process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const KEEP = ["PATH", "HOME", "ADS_PROVIDER", "GOOGLE_ADS_DEVELOPER_TOKEN", "GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET",
  "GOOGLE_ADS_REFRESH_TOKEN", "GOOGLE_ADS_LOGIN_CUSTOMER_ID", "META_ACCESS_TOKEN", "META_APP_SECRET", "META_CONVERSION_ACTION"];
const env = Object.fromEntries(KEEP.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
env.ADS_PROVIDER = "live";

const client = new Client({ name: "live-check", version: "0.0.0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: ["dist/index.js"], env }));

const call = async (name, args) => {
  const res = await client.callTool({ name, arguments: args });
  const text = res.content?.[0]?.text ?? "";
  if (res.isError) throw new Error(text);
  return JSON.parse(text);
};
const day = (offset) => new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10);
const days = Number(process.env.LIVE_DAYS ?? 30);
const win = { start_date: day(days), end_date: day(1) };
console.log(`window: ${win.start_date}..${win.end_date}`);

const listed = await call("list_accounts", {});
console.log(`list_accounts: ${listed.accounts.length} account(s)`);
for (const e of listed.errors ?? []) console.log(`  ${e.channel} failed: ${String(e.message).slice(0, 200)}`);
if (listed.disabled?.length) console.log(`  not configured: ${listed.disabled.join(", ")}`);
for (const a of listed.accounts) console.log(`  ${a.channel}  ${a.id}  ${a.name}  ${a.currency ?? ""}`);

for (const a of listed.accounts.slice(0, 3)) {
  try {
    const perf = await call("get_performance", { channel: a.channel, account_id: a.id, ...win, group_by: "campaign" });
    const t = perf.totals ?? {};
    console.log(`get_performance ${a.channel} ${a.id}: ${perf.groups?.length ?? 0} campaign(s), spend ${t.spend ?? "n/a"}, conversions ${t.conversions ?? "n/a"}`);
    const an = await call("find_anomalies", { channel: a.channel, account_id: a.id, ...win, metric: "spend" });
    console.log(`find_anomalies ${a.channel} ${a.id}: ${an.anomalies?.length ?? 0} flagged day(s)`);
  } catch (e) {
    console.log(`  ${a.channel} ${a.id}: ${String(e.message).slice(0, 300)}`);
  }
}
await client.close();
