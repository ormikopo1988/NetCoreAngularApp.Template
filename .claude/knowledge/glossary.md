# Glossary

Terms resolved once, so no skill asks again.

One line per term: meaning, enforcement, who and when.

- **slice** - one feature end to end: Domain entity, Application `<Feature>/` folder, Api controller, Persistence configuration, tests per layer - enforced: convention only - Orestis-Ierotheos Meikopoulos - 2026-09-16
- **location (weather forecast)** - optional free-text place name on a forecast (not coordinates, not an entity) - enforced: convention only - Orestis-Ierotheos Meikopoulos - 2026-09-16
- **location key** - the NFC-normalized, format-char-stripped, trimmed, upper-cased `location` that identifies stored forecasts (`weather_forecasts.location_query`) - enforced: `WeatherForecastsQuery.LocationKey` + unique index `(location_query, date)` - Orestis-Ierotheos Meikopoulos - 2026-09-28
