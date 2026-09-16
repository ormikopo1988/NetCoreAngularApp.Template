# Code conventions

Beyond `AGENTS.md`. Formatting and analyzers enforced by `.editorconfig` + `Directory.Build.props` (`AnalysisMode All`, warnings as errors, SonarAnalyzer.CSharp).

- **Standard file header:** none. File-scoped namespaces (error severity).
- **Concurrency model:** async/await end to end; `CancellationToken ct` on async public methods, passed to EF calls; no `ConfigureAwait` (CA2007 off); no sync-over-async.
- **Subsystem maps:** `docs/project-structure.md`, `docs/domain-and-features.md`, `docs/devops-and-infrastructure.md`.
