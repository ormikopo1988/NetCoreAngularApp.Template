# Testing principles

How tests are *written* here. Commands, framework, layout, and the test-scope policy stay in `verification-tooling.md`; this file is about what a good test looks like.

Generic bar: kit default (`conventions/bars/testing-principles.md`) - sizes by resources, state not interactions, DAMP, real over doubles, mock at boundaries, failing-first regression tests. The specifics below bind over it.

## Platform specifics (fill in)

- **Assertion style:** AwesomeAssertions (`.Should()`); FluentAssertions is legacy (anti-patterns). Client: Jasmine `expect`.
- **Test data:** static readonly fixtures in the test class; no builders.
- **Doubles tooling:** NSubstitute (unit tier). Never faked: Postgres - any test of queries or `SaveChanges` runs on the Testcontainers DB, never EF InMemory/SQLite or a substituted `DbSet`. Always faked: Open-Meteo (`FakeForecastProvider`, `StubHttpMessageHandler`) and the clock (`SettableTimeProvider`). Settled 2026-11-02, Orestis-Ierotheos Meikopoulos.
- **Small-test placement per layer:** Domain/Application/Api: matching `*.Tests.Unit`. Infrastructure has no unit project - its fixture-free tests live in `Application.Tests.Integration/Infrastructure/<Area>` (precedent `OpenMeteoForecastProviderTests`). Persistence: integration project only.
- **House test conventions:** `// Arrange / Act / Assert` comments; names `Method_Should<Outcome>_When<Condition>` (most tests; the legacy FluentAssertions files differ); every async call takes `TestContext.Current.CancellationToken`; integration classes extend `TestBase` (one assembly fixture, `AssemblyInfo.cs`); analyzers apply to tests (warnings are errors).
- **House deviations from the generic bar:** none
