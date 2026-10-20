# Provider contract fixtures

These are reduced, synthetic response values for tests, not captured live quotes or demo data served by the app. Field contracts were checked against the providers' official sources. Live authentication and reachability still require configured keys and the approved network policy.

- KIS: [official repository](https://github.com/koreainvestment/open-trading-api/tree/2077773a69a428daf63e148182511f068cc45de3/examples_llm), domestic_stock/inquire_price and overseas_stock/price plus their chk field maps; examples_user/kis_auth.py verifies OAuth tokenP and required headers. REST quotes are not represented as a WebSocket real-time feed. Quote timestamp and delay flag are unknown when absent.
- CoinGecko: [official Python SDK](https://github.com/coingecko/coingecko-python/tree/0f08896c452173f64def0d647dfe6cf2c8745838), simple/price and its types, demo environment and x-cg-demo-api-key header. Prices, last_updated_at and 24-hour percentage are separate fields. Absolute change is not supplied here.
- Frankfurter: [official repository](https://github.com/lineofflight/frankfurter), v2_spec and its rate query contract. v2/rates returns records with date/base/quote/rate; default rates blend official sources and are daily references, not execution exchange rates.

Checked 2026-10-20. The cloud runtime denied direct provider HTTPS/9443 CONNECT attempts under its current package-manager-only policy; no live provider success is claimed by these fixtures.

- Marketaux: provisional synthetic test contract (`data`, article title/source/published_at/url/description/entities). Official documentation remains CONNECT403; a third-party SDK is corroborating context only. Official response/auth/query and KR/US/crypto relevance validation are pending actual credentials and network access. These tests validate defensive normalization, not provider coverage.
