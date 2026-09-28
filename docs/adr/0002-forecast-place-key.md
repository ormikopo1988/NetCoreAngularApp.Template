# 0002 - Stored forecasts keyed by the normalized location input

**Status:** Accepted - Orestis-Ierotheos Meikopoulos - 2026-09-27

**Context:** Forecasts are stored per place (ADR 0001). A read must find stored rows even when the geocoding API is down, and concurrent refreshes must not duplicate rows.

**Decision:** Each row carries `location_query`, the caller's `location` (or the configured default) normalized for lookup:

- NFC-normalized
- format characters such as zero-width spaces removed
- trimmed
- upper-cased (analyzer rule CA1308 forbids lower-casing)

Lookup uses this key directly, with no geocoding call. A unique index on `(location_query, date)` guards against duplicate rows. A refresh loads that key's rows before calling the provider, then replaces them in one `SaveChanges`. A refresh that loses a race (unique violation `23505`, or a concurrency conflict) discards its write and serves the rows the other request stored. Any other write failure is a server error. The resolved place name is stored in `location` and returned to callers.

**Considered options:** keying by the geocoding result id (rejected: needs a geocoding call on every read, and cannot find stored rows while geocoding is down); no uniqueness guard (rejected: duplicate rows break paging totals).

**Consequences:** spellings that differ beyond case and whitespace ("Athens" vs "Athens, GR") store separate copies of the same place. Rows grow with distinct keys; a refresh prunes past rows only for its own key.
