# Changelog

## Unreleased

- `GOOGLE_ADS_DEVELOPER_TOKEN` is now optional. Google moved API access levels to the Cloud project that owns the OAuth client, and the developer-token header is ignored by the API. The header is still sent when the variable is set.
- `list_accounts` no longer fails as a whole when one channel fails (for example an expired Meta token): the working channel is listed and the failure goes into an `errors` field. It is still an error when every channel fails.
- `scripts/live-check.mjs`: a read-only check you can run against your own accounts.

## 0.1.0

First release.

- Four read-only tools: `list_accounts`, `get_performance`, `compare_channels`, `find_anomalies`.
- Synthetic data mode (default) with three planted anomalies, so the tools can be tried without an ad account.
- Google Ads (REST `googleAds:search`) and Meta Ads (Graph API insights) adapters behind one provider interface.
- Read-only checks: a recorded-request allow-list test and a source scan for write endpoints and methods.
