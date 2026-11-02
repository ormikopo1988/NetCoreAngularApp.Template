# Code conventions

Platform conventions the skills consult beyond what `CLAUDE.md` states for humans-and-agents writing code.

- **Standard file header:** none
- **Concurrency model:** async/await end to end; every async method takes a `CancellationToken` (`ct`) and passes it to EF and `HttpClient`; no sync-over-async; time from injected `TimeProvider`, never `DateTime.Now`.
- **Subsystem maps:** `docs/architecture.md`, `docs/domain-and-features.md`, `docs/project-structure.md`, `docs/devops-and-infrastructure.md` (drift: architecture).

Style is tool-enforced, not restated: `.editorconfig` (file-scoped namespaces as error, explicit `using`s - implicit usings only in AppHost), analyzers `AnalysisMode All` + SonarAnalyzer with warnings as errors (`Directory.Build.props`), central versions (`Directory.Packages.props`); client Prettier + angular-eslint, standalone components, `app` selector prefix.
