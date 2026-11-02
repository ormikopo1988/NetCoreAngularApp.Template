# Glossary

Terms resolved once, so specs, plans and reviews name things the same way. One line each.

- **location key** - the normalized lookup string a forecast row is stored and found under (caller's `location` or the configured default); avoid: location query, place key; enforced: convention only (code: `WeatherForecastsQuery.LocationKey()`, column `location_query`) - Orestis-Ierotheos Meikopoulos, 2026-11-02
- **place** - the geocoding match a location key resolved to, whose name is returned to callers; avoid: location (reserved for the caller's raw `location` query parameter); enforced: convention only (code: `GeocodedPlace`, column `location`) - Orestis-Ierotheos Meikopoulos, 2026-11-02
