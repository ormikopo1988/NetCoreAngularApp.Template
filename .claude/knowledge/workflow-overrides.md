# Workflow reference overrides

A skill naming these keys as **ours** checks here first; an entry present here overrides the skill's bundled reference file (see kit `CONVENTIONS.md`).

- **spec-template:** omit
- **plan-template:** omit
- **analysis-template:** omit
- **change-template:** omit
- **review-template:** omit
- **pr-artifact:** omit
- **ticket-normalization:** omit
- **ground-in-codebase:** omit
- **migration-playbook:** omit
- **security-review:** omit
- **adversarial-probe:** omit


## Isolation

Where a build lives, per `conventions/isolation.md`; `plan-to-code` and `quick-change` read this before asking. `worktree` (recommended), `branch`, or `ask`; absent -> `ask`.

Isolation: ask

## Review mode

`change-reviewer`'s mode for pipeline work, per its rubric: `advisory` or `gate` (regulated work; adds `critical` and `reject`); lane and trivial work: the tripwire only. A per-change policy lives here or at a path named here - the reviewer reads this key only. Absent -> advisory.

Review mode: advisory

## Lane ceiling

The most source files, tests aside, a `quick-change` blast radius may span; any positive number, absent -> 5.

Lane ceiling: 5
