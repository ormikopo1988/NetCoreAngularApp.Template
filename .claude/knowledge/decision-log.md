# Knowledge decision log

Adoption decisions and each refresh's drift, newest last. One line each: date - decision - who.

- 2026-11-02 - Bootstrap from kit 7.1.0 on a clean slate; the fill deleted in `b96224e` is not used as evidence - Orestis-Ierotheos Meikopoulos
- 2026-11-02 - Owner: Orestis-Ierotheos Meikopoulos; decision log lives in this file - Orestis-Ierotheos Meikopoulos
- 2026-11-02 - Settled in bootstrap: definition of green tiered by layer; anti-patterns = FluentAssertions, `*ngIf`/`*ngFor`; Result rule stands; CORS wired (`app.UseCors()` in `Program.cs`); doubles ladder real Postgres / fake network+clock; compatibility additive-only; glossary "location key", "place"; isolation `ask`; no DoD actions - Orestis-Ierotheos Meikopoulos
- 2026-11-02 - Picked without a question (every option fine): WCAG 2.1 AA target with lint as the only gate; review mode advisory; lane ceiling 5; no template overrides; Piraeus org overlay not offered (GitHub repo, overlay targets Azure DevOps) - bootstrap
- 2026-11-02 - `decision-log.md` sits in the folder by choice; schema diff reports it as "not in template" - expected - Orestis-Ierotheos Meikopoulos

## Open gaps (sanity ticket "add humidity to the forecast", 2026-11-02, owner Orestis-Ierotheos Meikopoulos)

- Do `docs/*.md` change in the same PR as code? No rule; the docs already drift (architecture stub).
- AppHost restore fails `NU1902` (`MessagePack` 2.5.302) - CI `dotnet restore` of the solution is probably red until fixed.
- SonarCloud quality gate (`sonar.qualitygate.wait=true`) thresholds are not recorded - a PR can fail on coverage nobody wrote down.
- Production health probe hits `/health`, mapped in Development only (observability).
- No alert channel (observability).
- 2026-11-02 - Knowledge digest approved - Orestis-Ierotheos Meikopoulos
- 2026-11-02 - Allow rules for declared checks written to `.claude/settings.json`; ADLC pointer block put in `AGENTS.md` (kit default is `CLAUDE.md`; chosen so every agent sees it, `CLAUDE.md` imports it) - Orestis-Ierotheos Meikopoulos
