# API conventions

How APIs and consumed interfaces are designed here - read when planning, classifying or reviewing an API surface; `quick-change`'s contract criterion reads the Compatibility policy line.

Generic bar: kit default (`conventions/bars/api-conventions.md`) - Hyrum's law, additive first, one version, contract first, one error shape, validate at boundaries, paginate from day one. The specifics below bind over it.

## Platform specifics (fill in)

- **Error shape + status mapping:** ProblemDetails via `ResultExtensions`: `title` = `ErrorCode` name, `status` = its value, `detail` = message, `eventId` + `traceId`. Unhandled: `GlobalExceptionHandler`, 500, `traceId` only.
- **`errors[].field` value convention:** none - one `detail` string. Model-binding failures bypass it (automatic 400 `ValidationProblemDetails`).
- **Versioning policy:** none; additive only.
- **Pagination convention:** offset, `Page`/`PageSize` query, defaults 1/10, max 100 (`BasePaginationQuery`); response `PaginatedList<T>`.
- **Consumer contracts:** `AppComponent` calls `GET /api/weather-forecasts` with no params - relies on default `pageSize` 10 covering 7 days; reads `date`, `temperatureC`, `temperatureF`, `summary`, `location`. No pinned test.
- **Compatibility policy:** new optional response field or query param: compatible; removed, renamed or retyped field, new required param, changed default or error shape: breaking (2026-11-02, Orestis-Ierotheos Meikopoulos).
- **Auth pattern:** none - threat-surface.
- **Contract artifacts:** `MapOpenApi` (Development only); client interfaces hand-written.
