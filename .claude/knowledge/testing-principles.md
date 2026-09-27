# Testing principles

How tests are *written* here. Commands and green policy: `verification-tooling.md`.

Generic bar: kit default (`conventions/bars/testing-principles.md`) - sizes by resources, state not interactions, DAMP, real over doubles, mock at boundaries, failing-first regression tests. The specifics below bind over it.

## Platform specifics (fill in)

- **Assertion style:** AwesomeAssertions for new tests, in files that don't import FluentAssertions (ambiguous `Should()`); mirror `Application.Tests.Unit/Common/Models/BasePaginationQueryTests.cs`. Client: Jasmine `expect` + `HttpTestingController`.
- **Test data:** inline object initializers in Arrange; integration tests add rows via `TestBase.DbContext` and remove them in `DisposeAsync` (`Application.Tests.Integration/WeatherForecasts/Services/WeatherForecastServiceTests.cs`). No builders.
- **Doubles tooling:** NSubstitute. Query behaviour is proven only against real Postgres (Integration); substituting `IApplicationDbContext` is for failure paths only. Never fake EF with in-memory providers.
- **Small-test placement per layer:** Domain -> `Domain.Tests.Unit`; Application -> `Application.Tests.Unit`; Api -> `Api.Tests.Unit` (internals visible); Persistence/Infrastructure -> `Application.Tests.Integration`.
- **House test conventions:** xUnit v3; `Method_ShouldOutcome_WhenCondition` names; `// Arrange / Act / Assert`; `TestContext.Current.CancellationToken` on every async call; one assembly fixture per integration project (`Application.Tests.Integration/AssemblyInfo.cs`).
- **Sensor:** none.
- **House deviations from the generic bar:** none.
