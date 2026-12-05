# ads-mcp-server: design

Status: draft for approval. Date: 2026-12-05. Author: Caleb Junwoo Park (built with Claude Code).

## Intent

Let an AI agent (Claude Desktop, Claude Code, Cursor) answer questions about Google Ads and Meta Ads performance without anyone pasting CSVs. It is a read-only MCP server, written in TypeScript and published to npm. It is the second tool of the 12-week GitHub plan and the public counterpart of the "ads monitoring" work on calebjunwoo.com.

Why this shape: a marketer should be able to run `npx ads-mcp-server`, see it work on synthetic data in under a minute, then point it at their own accounts by setting environment variables. Reviewers should be able to see from the code and tests that it cannot change anything in an ad account.

## Goals

1. Four tools: `list_accounts`, `get_performance`, `compare_channels`, `find_anomalies`.
2. Works with no credentials: a synthetic provider is the default and has injected anomalies so the tools have something real to find.
3. Google Ads and Meta adapters sit behind one provider interface, selected by environment variables.
4. Read-only is enforced by code and proven by tests, not only stated in the README.
5. Same standard as `growth-metrics-kit`: tests first, strict types, CI (lint, typecheck, tests, build, secret scan), published through npm trusted publishing with provenance, MIT license, English README plus a Korean translation delivered to Caleb.

## Non-goals

- Any write operation: no budgets, bids, pauses, creation, or label changes.
- Ad-group, keyword, creative or audience level reports. Campaign level only in v0.1.
- Other platforms (TikTok, LinkedIn), currency conversion, attribution modelling.
- OAuth flows, token storage, a web UI, a database. Credentials come from environment variables only.
- A hosted or remote (HTTP) transport. stdio only in v0.1.

## Anti-goals (a failure even if it runs)

- Any claim the code does not back. README states "verified against live accounts" only if Caleb ran it on his own accounts and says so; otherwise it says the adapters are tested against response shapes written from the public API docs.
- Client data, real account IDs, or internal product names anywhere in the repo, fixtures or history.
- A tool that returns an invented explanation. `find_anomalies` reports a statistical flag and numbers; it does not say why.
- Secrets in logs or error messages.

## Constraints

- Node 20 or later, TypeScript strict, ESM, official `@modelcontextprotocol/sdk` with `zod` schemas.
- Public repository `calebjunwoo/ads-mcp-server`, license MIT, commits authored as Caleb with no AI trailers.
- Synthetic or hand-written fixtures only. Fixtures are labelled as "written from API documentation, not recorded from an account".
- Google Ads: developer token, OAuth client id and secret, refresh token, optional manager (login) customer id. Meta: access token and app secret (for `appsecret_proof`). All via environment variables.

## Approaches considered

1. **Thin and deep (chosen):** four tools, adapters behind one interface, synthetic default, read-only proven by tests. Reuses the response-normalisation logic from `cross-channel-ads-dashboard` (same author), without its Next.js, database and OAuth code.
2. **Wide:** ten or more tools including keyword and creative reports. More surface that nobody has verified against a live account; rejected.
3. **Port the dashboard code as is:** fast, but drags web-app structure into an MCP server; rejected.

Caleb chose option 1.

## Design

### Data shape

Every provider returns rows of one shape, campaign by day:

`date (YYYY-MM-DD), channel ("google" | "meta"), account_id, campaign_id, campaign_name, currency, spend, impressions, clicks, conversions, conversion_value`

Derived metrics are computed in one place, never stored: `ctr = clicks / impressions`, `cpc = spend / clicks`, `cpa = spend / conversions`, `roas = conversion_value / spend`. A zero denominator gives `null`, not `Infinity` or `NaN`.

### Tools

| Tool | Input | Output |
|---|---|---|
| `list_accounts` | `channel?` | Accounts visible to the configured credentials: channel, id, name, currency |
| `get_performance` | `channel`, `account_id`, `start_date`, `end_date`, `group_by` = `campaign` or `day` | Totals and derived metrics per group |
| `compare_channels` | `start_date`, `end_date`, `google_account_id`, `meta_account_id` | Side by side spend, conversions, CPA, ROAS per channel and the difference |
| `find_anomalies` | `channel`, `account_id`, `start_date`, `end_date`, `metric` = `spend`, `cpa`, `roas` or `ctr`, `sensitivity?` | Flagged campaign-days: date, campaign, observed, expected, score |

Rules that apply to all tools: dates are validated, the range is capped (366 days), results are capped with an explicit `truncated: true` flag, and errors are readable messages that never include credentials.

`compare_channels` refuses to compare accounts with different currencies and says so. There is no conversion.

### Anomaly method

For each campaign and metric, compare each day with the median of the previous 14 days, using a robust score (median absolute deviation). Flag when the absolute score is above a threshold (default 3.5, adjustable through `sensitivity`). Need at least 7 days of history; otherwise the campaign is skipped and listed under `skipped`. The synthetic data injects known spikes and drops, and tests require them to be found with no more than a small number of false flags on the clean campaigns.

### Providers

- `synthetic` (default): seeded random generator, so output is reproducible. Two channels, a handful of campaigns each, weekly seasonality, injected anomalies.
- `google`: Google Ads `googleAds:search` query on the campaign resource with paging, a timeout, a result cap and a loop guard on page tokens. `cost_micros` converts to currency units.
- `meta`: Graph API insights at campaign level with daily increments, `appsecret_proof`, pagination host check, timeout and cap. Meta's `actions` and `action_values` are mapped to conversions and value using a documented, configurable action type (default `purchase`).

Provider selection: `ADS_PROVIDER=synthetic|live`. With `live`, the channels whose credentials are present are enabled; a missing credential disables that channel and `list_accounts` says so.

### Read-only proof

- Adapters take an injected `fetch`. A test harness records every request made while running all four tools and asserts that the only Google endpoint is `googleAds:search` or `customers:listAccessibleCustomers`, and the only Meta methods are GET.
- A test confirms there is no code path that sends a Google `:mutate` request or a non-GET Meta request.
- Mutation check (as in growth-metrics-kit): temporarily add a mutating call and confirm the test goes red. Recorded in the README under "How it was checked".

### Testing

Tests first for every unit: derived metrics, validation, anomaly detection, each tool handler, each adapter (against hand-written fixtures), the read-only harness, and one end-to-end test that starts the server over stdio and calls the tools through the SDK client. CI on Node 20 and 22: lint, typecheck, tests, build, `npm pack --dry-run`, gitleaks.

### Packaging and release

Package name `ads-mcp-server` if free on npm; otherwise `@calebjunwoo/ads-mcp-server`. `bin` entry for `npx`. Release v0.1.0 through a GitHub Release that triggers a publish workflow using npm trusted publishing (OIDC) with provenance, the same pattern as the PyPI release. Caleb registers the trusted publisher on npm; the package must exist first, so the first publish may need a one-time manual step that Claude will walk through.

README contents: what it is, a Claude Desktop config snippet, the four tools with a short example exchange on synthetic data, what each adapter assumes, how it was checked, what is not covered, "Built with Claude Code and Codex". A Korean translation is delivered to Caleb separately.

## Left to the builder

Exact synthetic campaign names and numbers, file layout, lint config, the precise wording of error messages, and the choice between `vitest` and the Node test runner (default: `vitest`).

## Calls made by Claude (to check)

- Campaign level only, stdio only, 366-day cap, 14-day baseline, 3.5 default threshold.
- No currency conversion; cross-currency comparison is an error.
- `purchase` as the default Meta conversion action.
- Fixtures are written from documentation, not recorded.
