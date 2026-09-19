# Threat surface

The surfaces the security pass checks a change against. **Threat-model first:** `conventions/bars/threat-model.md`.

## This platform's surfaces (fill in - the sweep iterates these)

- **Inputs / injections:** controller `[FromQuery]`/`[FromBody]` binding; EF LINQ only, no raw SQL - keep it that way.
- **Secrets & credentials:** Key Vault when `AZURE_KEY_VAULT_ENDPOINT` set (`Api/DependencyInjection.cs`); CI secrets in GitHub. Dev-only `postgres/postgres` in `Api/appsettings.json`, `docker-compose.yml` - never real values.
- **URL / SSRF trust:** no outbound calls; `HttpClient` defaults in `ServiceDefaults/Extensions.cs`.
- **Access control:** none - no authentication; `IUser`/`CurrentUser` is an unset stub. Any endpoint exposing or mutating user data needs an auth ADR first. CORS inert by design - policy from `AllowCors` registered (`Api/DependencyInjection.cs`) but no `app.UseCors()`; SPA is same-origin (wwwroot, dev `proxy.conf.js`). Enabling it: explicit origins, never wildcard with credentials.
- **Dependencies:** Snyk (critical threshold) + SonarCloud gate in `build.yml`, CodeQL; versions in `Directory.Packages.props`, client `package-lock.json`.
- **Error & debug surfaces:** no exception detail in responses (`GlobalExceptionHandler`); `/health`, `/alive`, OpenAPI, auto-migrate/seed are Development-only - keep gated.
- **AI / LLM features:** none in the app. CI: `.github/workflows/claude.yml` runs `claude-code-action` on `@claude` in issues/PR comments (public repo) - that text is untrusted prompt input; no author filter in `if:` (gap, README).
