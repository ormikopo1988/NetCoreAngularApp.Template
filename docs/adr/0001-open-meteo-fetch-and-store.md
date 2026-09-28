# 0001 - Weather forecasts: fetch from Open-Meteo, store, refresh on read

**Status:** Accepted - Orestis-Ierotheos Meikopoulos - 2026-09-27

**Context:** `GET /api/weather-forecasts` served five invented rows seeded in Development only. We want real forecasts without adding a background job or an API key.

**Decision:** The API fetches 7-day daily forecasts from Open-Meteo (geocoding + forecast APIs, free non-commercial tier) and stores them in `weather_forecasts`. The endpoint always serves stored rows. A read refreshes a place's rows when they are older than a configured age (default 1h). When the refresh fails, stored rows are served even if stale; if nothing is stored for that place, the response is `502`. An unknown place returns `404` when nothing is stored for it. If rows are stored, a geocoding no-match is treated as a failed refresh and the stored rows are served. "Today onward" uses the place-local date, from the UTC offset stored with each refresh. The fake seed is removed.

**Considered options:** live passthrough without storage (rejected: every outage fails the endpoint); a separate new endpoint (rejected: two sources of forecasts); a periodic background refresh (rejected: it would be the first hosted job, and needs a list of places).

**Consequences:** the first outbound HTTP dependency, driven by unauthenticated callers, with no rate limit (residual risk). The first read of a place, and the first read after the data goes stale, pays the upstream latency. Commercial forks need an Open-Meteo key.
