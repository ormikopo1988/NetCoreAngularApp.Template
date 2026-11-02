# Anti-pattern catalog

Patterns the review flags in new code. One line each: the pattern, why it's banned here, what to do instead (ideally a `mirror <file:line>` pointer).

- FluentAssertions in new or touched tests - commercial license, being replaced (`docs/tech-stack.md`) - instead: AwesomeAssertions, mirror `tests/NetCoreAngularApp.Template.Domain.Tests.Unit/Common/ResultsTests.cs`
- `*ngIf` / `*ngFor` (`NgIf`/`NgFor` imports) in client templates - superseded on Angular 19 - instead: built-in `@if` / `@for` control flow; existing use in `app.component.*` is legacy

Deliberate, not anti-patterns (settled 2026-11-02, Orestis-Ierotheos Meikopoulos): the service catch-all wrapping into `Results.InternalServerError` (CA1031 off in `.editorconfig`) is the Result rule in architecture, not a smell.
