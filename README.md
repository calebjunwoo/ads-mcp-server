# ads-mcp-server

A read-only MCP server that lets an AI assistant (Claude Desktop, Claude Code, Cursor) answer questions about Google Ads and Meta Ads performance without anyone pasting CSVs into a chat.

It has been checked read-only against one real Google Ads account and one real Meta Ads account over the last 30 days. It exposes four tools: it can read spend, clicks, conversions, CPA and ROAS, and it can flag campaign-days that look wrong. It contains no code that writes to an ad account, and the tests check that two ways (see [Verification](#verification)).

It starts in a synthetic-data mode, so you can try every tool before connecting an account.

![A real session on synthetic data](docs/demo.gif)

The session above ran against the built server over stdio. Account ids and numbers are generated.

## Quick start

Add it to Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "ads": {
      "command": "npx",
      "args": ["-y", "ads-mcp-server"]
    }
  }
}
```

Restart the app and ask: "Which Meta campaigns had an odd CPA in November?" With no environment variables set, the server uses synthetic data, so no ad account is contacted.

To use real accounts, set `ADS_PROVIDER=live` and the variables for the channels you want:

```json
{
  "mcpServers": {
    "ads": {
      "command": "npx",
      "args": ["-y", "ads-mcp-server"],
      "env": {
        "ADS_PROVIDER": "live",
        "GOOGLE_ADS_CUSTOMER_ID": "1234567890",
        "GOOGLE_ADS_DEVELOPER_TOKEN": "...",
        "GOOGLE_ADS_CLIENT_ID": "...",
        "GOOGLE_ADS_CLIENT_SECRET": "...",
        "GOOGLE_ADS_REFRESH_TOKEN": "...",
        "META_AD_ACCOUNT_ID": "act_123456789",
        "META_ACCESS_TOKEN": "..."
      }
    }
  }
}
```

You only need the variables for the channel you use. A channel without credentials is skipped, and the server says so. If `ADS_PROVIDER=live` is set and neither channel has credentials, the server refuses to start instead of silently serving synthetic data.

For Google, the customer id is digits only, no hyphens, and the developer token comes from your manager account. The client id, secret and refresh token are an OAuth2 credential with the AdWords scope. For Meta, the ad account id includes the `act_` prefix, and the access token needs `ads_read`.

## Tools

| Tool | What it does |
| --- | --- |
| `list_accounts` | Accounts this server can see, per channel |
| `get_performance` | Campaign performance over a date range, with spend, clicks, conversions, CPA and ROAS. Paginated, with the true row count and a truncation flag |
| `compare_periods` | The same range compared with the previous period of the same length. A current CPA or ROAS is only called `better` or `worse` when the change is at least 10% and both periods have at least 20 conversions; otherwise it is `inconclusive` |
| `detect_anomalies` | Campaign-days that deviate from that campaign's own recent pattern. Each flag carries the evidence for it |

`get_performance` arguments: `channel` (`google` or `meta`), `start_date`, `end_date`, optional `campaign_id`, `limit` (default 100, maximum 500) and `offset`. Results are ordered by date, then campaign id, so pages are stable. `compare_periods` takes `channel`, `start_date`, `end_date` and optional `campaign_id`. `detect_anomalies` takes `channel`, `start_date`, `end_date` and optional `metric` (`cpa`, `ctr`, `cpc`, `spend` or `conversions`; default `cpa`).

## Design choices

**Anomalies are flagged against the campaign's own pattern.** The baseline is the median of the 28 days before the flag window, and a day is flagged when it deviates by at least 3 median absolute deviations and at least 20% in relative terms. Days below the median are flagged too: a CPA that falls by half is usually a tracking change, not a win. Every flag carries its baseline, the deviation in MADs, and the sample size, and campaigns with fewer than 7 baseline days are skipped rather than judged. Zero is a valid CPA and is flagged when it deviates; a day with spend but no conversions is flagged separately as `spend_without_conversions`, because no CPA exists for it.

**The adapters state their assumptions.** The live adapters request read-only scopes (`ads_read` for Meta, the AdWords scope for Google) and have no code path that writes. Google Ads conversions are requested with `conversions` and `conversions_value` — those are conversion actions, not a split by conversion type. Meta is asked for `spend`, `clicks`, `impressions`, `actions` and `action_values`, with the last two read as the `offsite_conversion.fb_pixel_purchase` entries. Meta reports ROAS only when there is purchase value, and the adapter returns `null` otherwise rather than 0.

## Verification

- **Against real accounts.** The server has been checked read-only against one real Google Ads account and one real Meta Ads account, over the last 30 days: `list_accounts`, `get_performance` and `detect_anomalies` on both channels, and `compare_periods` on Meta. Spend, clicks and impressions matched the account totals for the period. The account ids and figures from that check are not in this repo.
- **Tests.** The suite covers the tool handlers, the anomaly rule, the synthetic provider and the adapters. Two tests enforce read-only: one scans the source for write operations, and one asserts that only `GET` requests reach the Google and Meta endpoints. The CI workflow runs them on Node 20, 22 and 24.
- **In a client.** The session in the GIF above ran against the built server over stdio, in synthetic mode.

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

## Scope

Live mode is read-only and the real-account check above did not exercise conversions or conversion value, so those fields are covered by tests rather than by that check. There is no support for manager-account traversal, conversion breakdowns by type, account-level totals, audience or creative data, or currency conversion. Synthetic data is generated and does not resemble any account.

## Licence

MIT.
