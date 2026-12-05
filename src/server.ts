import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Provider } from "./provider.js";
import { createTools, schemas } from "./tools.js";

export const SERVER_VERSION = "0.1.0";

const READ_ONLY = "Read-only: this tool never changes anything in an ad account. ";

const DESCRIPTIONS = {
  list_accounts: READ_ONLY + "List the Google Ads and Meta Ads accounts this server can see, with their currency. Call this first to get account ids.",
  get_performance:
    READ_ONLY + "Spend, impressions, clicks, conversions and conversion value for one account over a date range (at most 366 days), with CTR, CPC, CPA and ROAS, grouped by campaign or by day.",
  compare_channels:
    READ_ONLY + "Compare one Google Ads account with one Meta Ads account over the same dates: CPA and ROAS per channel and the difference. Refuses accounts in different currencies because it does no conversion.",
  find_anomalies:
    READ_ONLY + "Find campaign-days where spend, CPA, ROAS or CTR is far from the median of the previous 14 days (robust score, default threshold 3.5). Campaigns with under 7 days of history are listed as skipped.",
} as const;

export function buildServer(provider: Provider): McpServer {
  const server = new McpServer({ name: "ads-mcp-server", version: SERVER_VERSION });
  const tools = createTools(provider);

  const register = <K extends keyof typeof schemas>(name: K) => {
    server.registerTool(
      name,
      { description: DESCRIPTIONS[name], inputSchema: schemas[name].shape, annotations: { readOnlyHint: true, openWorldHint: true } },
      async (args: unknown) => {
        try {
          const result = await (tools[name] as (i: unknown) => Promise<unknown>)(args);
          return { content: [{ type: "text" as const, text: JSON.stringify(result) }] };
        } catch (error) {
          return { isError: true, content: [{ type: "text" as const, text: error instanceof Error ? error.message : "Unexpected error." }] };
        }
      },
    );
  };
  (Object.keys(schemas) as Array<keyof typeof schemas>).forEach(register);
  return server;
}
