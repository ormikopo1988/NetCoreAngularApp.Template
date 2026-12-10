# Decision records

Short notes on decisions that are expensive to reverse **and** surprising without their context. Read the ones that touch an area before changing it; if a change contradicts one, say so in the issue or PR instead of overriding it silently.

Smaller rules belong elsewhere: design rules in [`docs/standards.md`](../standards.md), factory decisions in [`docs/factory/spec.md`](../factory/spec.md).

## Format

One file per decision, `docs/adr/NNNN-<slug>.md`, numbered in order, never reused:

```markdown
# NNNN - <title>

**Status:** Proposed | Accepted | Superseded by NNNN - <name> - <date>

**Context:** one to three sentences: the problem and the forces.

**Decision:** what was decided.

**Considered options:** each rejected option and why (when it adds value).

**Consequences:** what gets easier, what gets harder, known risks (when it adds value).
```

A record is never deleted: a changed decision gets a new record, and the old one's status points at it. Add each record to the index below in the same change.

## Index

| # | Title | Status |
| --- | --- | --- |
| | None yet | |

Numbers 0001 and 0002 are taken: they recorded the Open-Meteo forecast provider (fetch-and-store, forecast place key), which was reverted from `main` and lives on branch `feature/open-meteo-forecast-provider`; read them with `git show 6330089^:docs/adr/0001-open-meteo-fetch-and-store.md` and `git show 6330089^:docs/adr/0002-forecast-place-key.md`. The next record is 0003.
