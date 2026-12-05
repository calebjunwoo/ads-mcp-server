import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { createLiveProvider } from "./live.js";
import { buildServer } from "./server.js";
import { createSyntheticProvider } from "./synthetic.js";

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const live = config.provider === "live";
  const server = buildServer(live ? createLiveProvider(config) : createSyntheticProvider());
  await server.connect(new StdioServerTransport());
  const off = config.disabled.length ? ` (${config.disabled.join(", ")} not configured)` : "";
  process.stderr.write(
    live
      ? `ads-mcp-server: live mode, read-only${off}\n`
      : "ads-mcp-server: running on synthetic data (no ad account is contacted)\n",
  );
}

main().catch((error: unknown) => {
  process.stderr.write(`ads-mcp-server: ${error instanceof Error ? error.message : "failed to start"}\n`);
  process.exit(1);
});
