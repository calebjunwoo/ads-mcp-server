# ads-mcp-server Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A read-only MCP server (stdio, TypeScript, npm) that answers Google Ads and Meta Ads performance questions, with a synthetic-data default.

**Architecture:** One provider interface returns campaign-by-day rows in a single shape. Pure functions compute derived metrics and anomalies. Four tool handlers sit on the provider interface. The MCP layer only wires handlers to the SDK.

**Tech Stack:** Node 20+, TypeScript strict (ESM), `@modelcontextprotocol/sdk`, `zod`, `vitest`, `eslint`, `tsup` (build), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-05-ads-mcp-server-design.md`

## Global Constraints

- Read-only: no Google `:mutate`, no non-GET Meta request, anywhere in `src/`.
- Synthetic default; credentials only from environment variables, never logged or echoed in errors.
- Date range cap 366 days, dates `YYYY-MM-DD`, results capped with `truncated: true`.
- Derived metrics computed only in `src/metrics.ts`; zero denominator gives `null`.
- Fixtures are hand-written from public API docs and labelled so. No client data, no real IDs, no internal product names.
- Commits authored as Caleb Junwoo Park, no AI trailers. MIT license. Node 20 and 22 in CI.
- Before using the MCP SDK, read the installed package's README/types in `node_modules/@modelcontextprotocol/sdk` for the current server and tool-registration API.

## Review Focus

1. Flat metric history (MAD = 0): anomaly scoring must not divide by zero and must still flag a clear jump. (Task 3)
2. Zero impressions, clicks, conversions or spend: derived metrics return `null`, never `NaN` or `Infinity`. (Task 1)
3. Account IDs typed as `123-456-7890`, `act_123` or with spaces: normalised; anything else is a readable error. (Task 2)
4. Paginated responses that loop or point to another host: stop with an error, never follow. (Tasks 6, 7)
5. Errors from adapters must not contain tokens, even when the upstream error message echoes them. (Task 8)

---

### Task 1: Project scaffold, row type, derived metrics

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `eslint.config.js`, `.gitignore`, `LICENSE` (MIT, Caleb Junwoo Park), `src/types.ts`, `src/metrics.ts`
- Test: `tests/metrics.test.ts`

**Interfaces:**
- Produces: `type Channel = "google" | "meta"`; `interface Row { date: string; channel: Channel; account_id: string; campaign_id: string; campaign_name: string; currency: string; spend: number; impressions: number; clicks: number; conversions: number; conversion_value: number }`; `interface Totals { spend; impressions; clicks; conversions; conversion_value }`; `sumRows(rows: Row[]): Totals`; `derive(t: Totals): { ctr: number|null; cpc: number|null; cpa: number|null; roas: number|null }`.

- [ ] **Step 1:** Write `tests/metrics.test.ts`: `derive` of spend 100, impressions 10000, clicks 200, conversions 10, value 500 gives ctr 0.02, cpc 0.5, cpa 10, roas 5; each field is `null` when its denominator is 0 (four separate assertions); `sumRows([])` is all zeros.
- [ ] **Step 2:** Run `npx vitest run tests/metrics.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Create the scaffold files and implement `src/types.ts` and `src/metrics.ts` to the signatures above. Scripts: `build` (tsup, ESM, with shebang banner for the bin), `test`, `lint`, `typecheck`.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`, `npm run lint`. Expected: all pass.
- [ ] **Step 5:** Commit `feat: row type and derived metrics`.

### Task 2: Provider interface, validation, synthetic provider

**Files:**
- Create: `src/provider.ts`, `src/validate.ts`, `src/synthetic.ts`
- Test: `tests/validate.test.ts`, `tests/synthetic.test.ts`

**Interfaces:**
- Consumes: `Row`, `Channel` from Task 1.
- Produces: `interface Account { channel: Channel; id: string; name: string; currency: string }`; `interface Provider { listAccounts(channel?: Channel): Promise<Account[]>; fetchRows(q: { channel: Channel; accountId: string; startDate: string; endDate: string }): Promise<Row[]> }`; `assertDateRange(start: string, end: string): void` (throws `Error` with readable message for bad format, start after end, or more than 366 days); `normalizeAccountId(channel: Channel, raw: string): string`; `createSyntheticProvider(seed?: number): Provider` and exported `SYNTHETIC_ANOMALIES: Array<{ channel; campaign_id; date; metric }>` listing the injected anomalies.

- [ ] **Step 1:** Tests: `assertDateRange` rejects `2026-13-01`, start after end, and 367 days, accepts 366; `normalizeAccountId("google","123-456-7890")` is `1234567890`, `("meta","act_123456")` is `123456`, `" 123 "` trimmed, `"abc"` throws; synthetic provider with the same seed returns identical rows twice; different seeds differ; it has two channels with different currencies is NOT required, but each account has one currency; for a 60-day range, every entry of `SYNTHETIC_ANOMALIES` falls inside the data and its day differs from the campaign's trailing-median level by more than 3x the typical day-to-day spread.
- [ ] **Step 2:** Run the two test files. Expected: FAIL.
- [ ] **Step 3:** Implement. Synthetic: seeded PRNG (mulberry32), 2 accounts per channel with 3 to 4 campaigns, weekly seasonality, at least 3 injected anomalies (a spend spike, a conversion drop, a CTR drop).
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat: provider interface, validation and synthetic data`.

### Task 3: Anomaly detection

**Files:**
- Create: `src/anomalies.ts`
- Test: `tests/anomalies.test.ts`

**Interfaces:**
- Consumes: `Row`, `derive`, `sumRows`.
- Produces: `type AnomalyMetric = "spend" | "cpa" | "roas" | "ctr"`; `interface Anomaly { date: string; campaign_id: string; campaign_name: string; metric: AnomalyMetric; observed: number; expected: number; score: number }`; `findAnomalies(rows: Row[], opts: { metric: AnomalyMetric; sensitivity?: number }): { anomalies: Anomaly[]; skipped: Array<{ campaign_id: string; reason: string }> }`. Baseline is the median of the previous 14 days; score is `(observed - median) / (1.4826 * MAD)`; default threshold 3.5; fewer than 7 prior days means the campaign goes to `skipped`.

- [ ] **Step 1:** Tests: a flat series with one 5x spike flags exactly that day (this covers MAD = 0: the scale never drops below 10% of the median (1e-9 if the median is 0). Decision after the first run: with the 5%-only-when-MAD-is-0 rule, weekday dips on the synthetic data raised 15 false flags; the 10% floor leaves one); a clean noisy series flags nothing at default sensitivity; a campaign with 5 days lands in `skipped`; the synthetic provider's injected anomalies are all found and clean campaigns have at most 1 false flag in total; `cpa` with zero conversions on a day is skipped for that day, not flagged as infinity.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement `findAnomalies`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat: robust anomaly detection`.

### Task 4: Tool handlers

**Files:**
- Create: `src/tools.ts`
- Test: `tests/tools.test.ts`

**Interfaces:**
- Consumes: `Provider`, `Row`, `derive`, `sumRows`, `findAnomalies`, `assertDateRange`, `normalizeAccountId`.
- Produces: `createTools(provider: Provider): { list_accounts(input): Promise<Result>; get_performance(input): Promise<Result>; compare_channels(input): Promise<Result>; find_anomalies(input): Promise<Result> }` where each input has a zod schema exported as `schemas` (same keys) and `Result` is plain JSON-serialisable data. `get_performance` groups by `campaign` or `day`; results over 500 groups are cut with `truncated: true`. `compare_channels` throws a readable error naming both currencies when they differ.

- [ ] **Step 1:** Tests against the synthetic provider: totals from `get_performance` equal a manual sum of `fetchRows`; `group_by: "day"` returns one entry per date; `compare_channels` between a USD account and an account in another currency rejects with a message containing both currency codes and "no conversion"; same-currency comparison returns per-channel CPA and ROAS plus differences; `find_anomalies` returns the injected anomalies; an unknown account id gives a readable error; bad dates give the `assertDateRange` message.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement handlers and `schemas`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat: four read-only tools`.

### Task 5: MCP server over stdio and end-to-end test

**Files:**
- Create: `src/server.ts` (builds the server from a `Provider`), `src/index.ts` (bin entry: reads env, picks provider, connects stdio), `src/config.ts` (`loadConfig(env): { provider: "synthetic" | "live"; google?: GoogleCreds; meta?: MetaCreds }`)
- Test: `tests/e2e.test.ts`, `tests/config.test.ts`

**Interfaces:**
- Consumes: `createTools`, `schemas`, `createSyntheticProvider`.
- Produces: `buildServer(provider: Provider): McpServer`; `loadConfig`. Env names: `ADS_PROVIDER`, `GOOGLE_ADS_DEVELOPER_TOKEN`, `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_REFRESH_TOKEN`, `GOOGLE_ADS_LOGIN_CUSTOMER_ID` (optional), `META_ACCESS_TOKEN`, `META_APP_SECRET`, `META_CONVERSION_ACTION` (default `purchase`).

- [ ] **Step 1:** Tests: `loadConfig({})` selects synthetic; `ADS_PROVIDER=live` with only Meta variables enables Meta and reports Google as disabled; the e2e test spawns `node dist/index.js` over stdio using the SDK client, lists exactly the four tools, calls `find_anomalies` on synthetic data and receives the injected anomalies.
- [ ] **Step 2:** Run (after `npm run build` for e2e). Expected: FAIL.
- [ ] **Step 3:** Implement. Tool descriptions state that everything is read-only.
- [ ] **Step 4:** Run `npm run build && npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: stdio MCP server`.

### Task 6: Google Ads adapter

**Files:**
- Create: `src/google.ts`, `tests/fixtures/google-search-page1.json`, `tests/fixtures/google-search-page2.json`
- Test: `tests/google.test.ts`

**Interfaces:**
- Produces: `createGoogleProvider(creds: GoogleCreds, deps?: { fetch?: typeof fetch }): Provider`. Uses OAuth refresh to get an access token, `customers:listAccessibleCustomers` for `listAccounts`, and `googleAds:search` with a campaign-by-day query for `fetchRows`. Converts `cost_micros` to currency units. Timeout 15 s, max 100,000 rows, stops if a page token repeats.

- [ ] **Step 1:** Fixtures start with a comment field `"_note": "written from API documentation, not recorded from an account"`. Tests with injected `fetch`: two pages merge into rows; `costMicros: 2500000` becomes `spend` 2.5; a repeated page token throws; a non-OK response throws a readable error; the request sent to `fetchRows` is a POST to a URL ending `googleAds:search` and contains the `developer-token` header.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat: Google Ads read-only adapter`.

### Task 7: Meta adapter

**Files:**
- Create: `src/meta.ts`, `tests/fixtures/meta-insights-page1.json`, `tests/fixtures/meta-insights-page2.json`
- Test: `tests/meta.test.ts`

**Interfaces:**
- Produces: `createMetaProvider(creds: MetaCreds, deps?: { fetch?: typeof fetch; conversionAction?: string }): Provider`. GET only, `appsecret_proof` (HMAC-SHA256 of the token with the app secret), campaign-level daily insights, `listAccounts` from `me/adaccounts`. Maps `actions` and `action_values` entries of the configured type to `conversions` and `conversion_value`. Refuses to follow `paging.next` to any host except `graph.facebook.com`. Cap 10,000 rows with an error on overflow.

- [ ] **Step 1:** Tests with injected `fetch`: pages merge; the default action `purchase` is used and `META_CONVERSION_ACTION=lead` switches it; a `paging.next` on another host throws and no request is made to it; every request has method GET; the URL contains `appsecret_proof`; the access token appears only in the `Authorization` header, not in any URL.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat: Meta read-only adapter`.

### Task 8: Live provider wiring, read-only proof, secret hygiene

**Files:**
- Create: `src/live.ts` (combines enabled adapters into one `Provider`)
- Modify: `src/index.ts` to use it when `ADS_PROVIDER=live`
- Test: `tests/readonly.test.ts`, `tests/secrets.test.ts`

**Interfaces:**
- Consumes: both adapters, `createTools`.
- Produces: `createLiveProvider(config: Config, deps?: { fetch?: typeof fetch }): Provider`.

- [ ] **Step 1:** `readonly.test.ts`: run all four tools against the live provider with a recording `fetch` that serves the fixtures; assert every recorded request is either a Google `googleAds:search` POST, a Google `listAccessibleCustomers` GET, the OAuth token POST, or a Meta GET; assert no URL contains `:mutate`. Add a static test that reads `src/**/*.ts` and fails if it finds `:mutate`, `method: "PUT"`, `"DELETE"` or `"PATCH"`. `secrets.test.ts`: make upstream error bodies echo the token and refresh token; assert the thrown message and the tool result contain neither.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement `createLiveProvider` and an `redact(text, secrets)` helper used on every adapter error.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Mutation check: temporarily add a `:mutate` call or a POST to Meta in an adapter; confirm `readonly.test.ts` goes red; revert. Record this in the README under "How it was checked". Commit `feat: live provider and read-only proof`.

### Task 9: CI, release workflow, README, demo GIF

**Files:**
- Create: `.github/workflows/ci.yml`, `.github/workflows/publish.yml`, `.gitleaks.toml` if needed, `CHANGELOG.md`, `README.md`, `docs/demo.gif`, `docs/demo.tape` (or the script that made it)
- Modify: `package.json` (`bin`, `files`, `repository`, `keywords`, `engines`, `publishConfig.provenance`)

- [ ] **Step 1:** `ci.yml`: Node 20 and 22, `npm ci`, lint, typecheck, test, build, `npm pack --dry-run`; a separate gitleaks job. `publish.yml`: on release published, `id-token: write`, `npm publish --provenance --access public`, environment `npm`.
- [ ] **Step 2:** Demo GIF: record a real session on synthetic data (an MCP client asking for anomalies in Meta last 30 days) using a terminal recorder; no real account ids. Keep it under 3 MB.
- [ ] **Step 3:** README: what it is, 60-second quick start (`npx ads-mcp-server`, Claude Desktop config JSON), the four tools with one example each, environment variables table, what each adapter assumes, "How it was checked" (tests, read-only proof and mutation check, fixtures written from docs), "Not covered", "Built with Claude Code and Codex". Do not claim live-account verification.
- [ ] **Step 4:** Run `npm ci && npm run lint && npm run typecheck && npm test && npm run build && npm pack --dry-run`. Expected: all pass; the tarball contains only `dist`, README, LICENSE.
- [ ] **Step 5:** Commit `docs: README, CI and release workflow`. Stop before any public step: Caleb approves the README, then creates the public repo, then npm publishing is set up (package name check, one-time manual first publish if needed, trusted publisher), then the GitHub Release.
