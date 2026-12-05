import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { buildServer } from "./server.js";
import { createSyntheticProvider } from "./synthetic.js";

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  if (config.provider === "live") throw new Error("Live mode is not available in this build yet.");
  const server = buildServer(createSyntheticProvider());
  await server.connect(new StdioServerTransport());
  process.stderr.write("ads-mcp-server: running on synthetic data (no ad account is contacted)\n");
}

main().catch((error: unknown) => {
  process.stderr.write(`ads-mcp-server: ${error instanceof Error ? error.message : "failed to start"}\n`);
  process.exit(1);
});
