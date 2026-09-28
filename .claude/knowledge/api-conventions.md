# API conventions

How APIs and consumed interfaces are designed here.

Generic bar: kit default (`conventions/bars/api-conventions.md`) - Hyrum's law, additive first, one version, contract first, one error shape, validate at boundaries, paginate from day one. The specifics below bind over it.

## Platform specifics (fill in)

- **Error shape + status mapping:** RFC 7807 `ProblemDetails` - `title` = `ErrorCode` name, `status` = its value, `detail` = message, extensions `eventId`, `traceId` (`Api/Extensions/ResultExtensions.cs`). Unhandled -> 500 "Server failure" + `traceId` (`Api/Infrastructure/GlobalExceptionHandler.cs`).
- **`errors[].field` value convention:** none - validation failures are one `detail` string via `Results.ValidationFailed` (400), wire name in the message (`"pageSize must be ..."`).
- **Versioning policy:** none; additive-only. Routes `api/<kebab-plural>`.
- **Pagination convention:** query `page`, `pageSize` (defaults 1/10; `page >= 1`, `pageSize` 1-100 via `BasePaginationQuery.Validate()`, else 400) -> `PaginatedList{items,page,pageSize,total,hasNextPage}`; offset.
- **Consumer contracts:** `app.component.ts` GETs `/api/weather-forecasts` without params, reads `items` including the optional `location` field; pinned by `app.component.spec.ts`. The endpoint takes an optional `location` query param (absent -> configured default).
- **Compatibility policy:** new optional response field compatible; removed/renamed/retyped field, new required param, changed error shape breaking.
- **Auth pattern:** none - see threat-surface.
- **Contract artifacts:** `Microsoft.AspNetCore.OpenApi`, mapped in Development only; controllers declare `[ProducesResponseType]` per status; no codegen.
- **Sensor:** none.
