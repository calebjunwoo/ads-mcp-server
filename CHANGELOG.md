# Changelog

## 0.1.0

First release.

- Four read-only tools: `list_accounts`, `get_performance`, `compare_channels`, `find_anomalies`.
- Synthetic data mode (default) with three planted anomalies, so the tools can be tried without an ad account.
- Google Ads (REST `googleAds:search`) and Meta Ads (Graph API insights) adapters behind one provider interface.
- Read-only checks: a recorded-request allow-list test and a source scan for write endpoints and methods.
