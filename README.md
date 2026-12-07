# ads-mcp-server

A read-only MCP server that lets an AI assistant (Claude Desktop, Claude Code, Cursor) answer questions about Google Ads and Meta Ads performance without anyone pasting CSVs into a chat.

It exposes four tools. It can read spend, clicks, conversions, CPA and ROAS, and it can flag campaign-days that look wrong. It contains no code that writes to an ad account, and the tests check that two ways (see [How it was checked](#how-it-was-checked)).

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
        "META_ACCESS_TOKEN": "...",
        "META_APP_SECRET": "..."
      }
    }
  }
}
```

A channel with no credentials stays off. `list_accounts` names it as disabled, and asking for it directly returns a clear "not configured" error.

## The four tools

Every tool is read-only. Account ids can be written with dashes or an `act_` prefix.

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `list_accounts` | Lists the accounts the server can see, with currency | `channel` (optional) |
| `get_performance` | Spend, impressions, clicks, conversions and conversion value, plus CTR, CPC, CPA and ROAS, grouped by campaign or by day | `channel`, `account_id`, `start_date`, `end_date`, `group_by` |
| `compare_channels` | CPA and ROAS for one Google account and one Meta account over the same dates, and the difference | `google_account_id`, `meta_account_id`, `start_date`, `end_date` |
| `find_anomalies` | Campaign-days where spend, CPA, ROAS or CTR sits far from the recent norm | `channel`, `account_id`, `start_date`, `end_date`, `metric`, `sensitivity` |

Date ranges are `YYYY-MM-DD` and capped at 366 days. A ratio with a zero denominator comes back as `null`, never as infinity.

Example, `find_anomalies` on the synthetic Meta account for November with `metric=cpa`:

```text
2026-11-18  Prospecting Lookalike: CPA 613.15 vs usual 47.37  (score 95.4)
```

`compare_channels` refuses two accounts in different currencies. It does no currency conversion, so the error names both currencies and asks you to pick accounts that match.

### How `find_anomalies` decides

For each campaign and day, the baseline is the median of the previous 14 calendar days. Days with no delivery have no row, so a pause shortens the window instead of reaching further back. The score is `(observed - median) / (1.4826 * MAD)`, where MAD is the median absolute deviation of those days. The scale is never allowed below 10% of the baseline, because ad accounts swing with the weekday and small conversion counts, and a flat history would otherwise turn a 2% wobble into a huge score. The default threshold is 3.5 and `sensitivity` changes it.

A campaign needs more than 7 days with a defined value to be scored. Others are returned in a `skipped` list with the reason, which includes low-volume campaigns on CPA or ROAS. A day where the metric is undefined, such as CPA on a day with zero conversions, is never flagged.

The 10% floor is a trade-off. It keeps normal weekday swings from raising false alarms, and it also means a campaign with a very steady history needs a jump of roughly 35% to be flagged.

## Configuration

| Variable | Needed for | Notes |
| --- | --- | --- |
| `ADS_PROVIDER` | all | `synthetic` (default) or `live` |
| `GOOGLE_ADS_DEVELOPER_TOKEN` | Google, optional | Google no longer requires it: access levels now come from the Cloud project that owns the OAuth client. Sent only if you set it |
| `GOOGLE_ADS_CLIENT_ID` | Google | OAuth client |
| `GOOGLE_ADS_CLIENT_SECRET` | Google | OAuth client |
| `GOOGLE_ADS_REFRESH_TOKEN` | Google | You bring the refresh token; the server does not run the consent flow |
| `GOOGLE_ADS_LOGIN_CUSTOMER_ID` | Google, optional | Manager account id when you reach clients through an MCC |
| `META_ACCESS_TOKEN` | Meta | Needs read access to ads |
| `META_APP_SECRET` | Meta | Used to sign each request (`appsecret_proof`) |
| `META_CONVERSION_ACTION` | Meta, optional | Default `purchase`. Set `lead`, `complete_registration` and so on |

Setting only some of a channel's variables is an error that names the missing ones. Error messages never include the values, and upstream error text is cleaned of credentials before it is shortened.

## What each adapter assumes

Google Ads, via the REST `googleAds:search` endpoint (API v26):
- One query on the `campaign` resource with `segments.date`, so you get one row per campaign per day.
- `spend` is `cost_micros` divided by 1,000,000. `conversions` and `conversion_value` are the account's own "Conversions" and "Conversions value" columns.
- `list_accounts` leaves out manager accounts and accounts the credentials cannot read. With `GOOGLE_ADS_LOGIN_CUSTOMER_ID` set, it asks that manager for its client accounts, because clients reached through a manager do not appear in `listAccessibleCustomers`. If every account lookup fails, the upstream error is shown instead of an empty list. If only one channel fails, the other channel's accounts are still listed and the failure is reported in an `errors` field.
- Up to 100,000 rows per call, 15 seconds per request, and a stop if a page token repeats.

Meta Ads, via Graph API insights (v25.0):
- Campaign level, daily. `conversions` and `conversion_value` sum the `actions` and `action_values` entries whose type exactly matches the configured action, so `purchase` does not include `omni_purchase`.
- The attribution window is whatever the ad account uses by default.
- Only GET requests. The token travels in the `Authorization` header, and any `access_token` found in a next-page link is removed before the request. A `paging.next` link to any host other than `graph.facebook.com` is refused.
- Up to 10,000 rows per call, with an error beyond that.

## How it was checked

- 78 tests, written test-first, run in CI on Node 20 and 22.
- **Read-only proof.** A test runs all four tools against the live provider with a recording `fetch` and asserts every request is one of: the Google OAuth token call, `listAccessibleCustomers`, a `googleAds:search` POST, or a Meta GET. A second test searches every file in `src/` for the literal text `:mutate` and the methods PUT, DELETE and PATCH. Both checks are limited: the first covers only the code paths the tools run, and the second would miss a URL assembled from pieces.
- **Mutation check.** I broke it on purpose three ways: Meta requests switched to POST, the Google endpoint switched to `googleAds:mutate`, and a PATCH added to the Google adapter. Each change turned the read-only tests red, and I reverted each one.
- **Secrets.** Tests make the fake upstream echo every credential back inside its error body and assert that none of them appears in the thrown error or in the tool result.
- **Synthetic data has planted faults.** Three anomalies are injected on purpose, and a test asserts the detector finds each one with at most one false flag across all accounts.
- Gitleaks runs in CI.
- Real accounts. `scripts/live-check.mjs` ran read-only against one Meta ad account and one Google client account for the last 30 days. Totals per campaign were compared by hand with each platform's own reports.
- Found and fixed: Google `conversions` came back as a string in one field; the adapter now parses it. A test covers it.

What this does not show: these checks used one account per channel, so they are a spot check. (2026-12) Meta: 1 ad account, 30 days, daily rows per campaign. Spend and impressions per campaign matched Ads Manager. Google: 1 client account under a manager account, 30 days. Spend and clicks per campaign matched the Google Ads interface.

Not checked: conversions and conversion value, accounts with more than one currency, accounts big enough to need paging, ranges longer than 30 days, and `find_anomalies` on real history. The fixtures in `tests/fixtures` are written from the API documentation unless a file says otherwise.
## Not covered

- Writes of any kind. That is deliberate and permanent.
- Currency conversion between accounts.
- Ad-, ad set- or keyword-level data, and channels other than Google Ads and Meta Ads.
- Running the OAuth consent flow or refreshing Meta tokens for you.
- Caching and rate-limit back-off. Each tool call makes fresh requests.

## Development

```bash
npm ci
npm test        # builds first, then runs the suite, including the stdio end-to-end test
npm run lint && npm run typecheck
```

The demo GIF is rendered from a real session: `node docs/demo/session.mjs` captures the output and `python3 docs/demo/render.py` draws it.

Built solo by Caleb Junwoo Park with Claude Code and Codex. MIT licence.
