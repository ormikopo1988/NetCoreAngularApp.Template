# Project Knowledge - the ADLC concept contract

**Owner:** Orestis-Ierotheos Meikopoulos
**Kit schema:** 7.1.0
**Decision log:** `.claude/knowledge/decision-log.md`

Copy this folder to `.claude/knowledge/` and fill each stub for your platform. The `adlc-knowledge-bootstrap` skill automates the fill: it derives the evidence-backed stubs from the repo and interviews you only on the judgments the code cannot settle. The ADLC skills consult Knowledge **by concept** (never by file path); these stubs enumerate every concept a skill may ask for, so nothing has to be reverse-engineered from the skill texts.

Rules:

- **Pointer, not truth.** Knowledge points at the live code; where they disagree, the code wins and the drift gets flagged. Keep entries short - names, paths, commands, one-line judgments; names and paths over line numbers; a doc that already says it gets a link.
- **Waive, don't delete.** A concept that doesn't apply gets `Not applicable: <why>` as its body, so a skill consulting it gets an explicit answer instead of silence.
- **One concept per file.** Add project-specific concepts as new files; don't overload these.
- **At most 200 words per stub** (the kit lint holds the templates to it; bootstrap VERIFY holds the fill). A stub is re-read on most turns of most skills - point at a doc instead of restating it.

## Four jobs - and what each does left empty

| Job | Stubs | If left empty |
|---|---|---|
| **Facts about your project** - things the plugin can't know | `verification-tooling`, `architecture`, `threat-surface`, `targets-variants`, `localization`, `ticketing`, `design-system`, `anti-patterns`, `code-conventions`, `adr`, `glossary` | No default is possible - the skill **asks you**. Works, but chatty: each fact you fill pre-answers a question the skills otherwise keep asking. |
| **Hooks** - extend behavior | `dod` | Nothing happens - no-op by design. |
| **Overrides** - replace bundled defaults | `workflow-overrides`, `concern-set` | The **bundled default** applies - the skills' own reference templates, the spec template's built-in concern list. |
| **Seeded defaults** - a generic bar plus your specifics | `testing-principles`, `observability`, `api-conventions`, `accessibility`, `performance` | The kit's generic bar (`conventions/bars/<name>.md`, one pointer line in each stub) binds as written - reasonable everywhere, tuned nowhere; fill each stub's *Platform specifics* as you learn. |

Filling is incremental, not a gate (see `ADOPTION.md` section 2): `verification-tooling` first - it's the most-consulted stub - then waive what doesn't apply and fill the rest as you learn. Note that some facts are **judgments the code can't settle** - which pattern is legacy (`architecture`), what counts as an anti-pattern - an agent exploring the codebase would mirror the dominant precedent and get these exactly wrong; they exist only here.

## The concepts

Open only the stubs whose *Consulted by* column names your skill; the rest on a hit.

| Stub | Concept | Consulted by |
|---|---|---|
| `verification-tooling.md` | build / lint / type-check / test / e2e commands; test layout | spec-to-plan, plan-to-code, quick-change, change-reviewer, troubleshoot, resolving-merge-conflicts |
| `architecture.md` | layer chain, architecture registry (modern vs legacy), base types | idea-to-spec, spec-to-plan, scope-change, quick-change, change-reviewer, explain, troubleshoot |
| `anti-patterns.md` | catalogued anti-patterns | change-reviewer |
| `design-system.md` | shared / design-system components to reuse | scope-change, spec-to-plan, change-reviewer |
| `threat-surface.md` | security surfaces to check a change against | spec-to-plan, quick-change, change-reviewer |
| `targets-variants.md` | target/variant model, build-for-all rule | scope-change, spec-to-plan, plan-to-code, quick-change |
| `concern-set.md` | cross-cutting production-readiness concern set | idea-to-spec, scope-change, change-reviewer |
| `localization.md` | localization catalog and key conventions | spec-to-plan |
| `ticketing.md` | work-item / design / attachment tooling; the integration branch; PR creation; the AI-disclosure wording | scope-change, quick-change, plan-to-code, change-reviewer |
| `dod.md` | per-step Definition-of-Done closing actions | every skill except `explain` and `red-green` (no artifact of their own); `poc` included |
| `workflow-overrides.md` | "our `<thing>`" template overrides; the isolation default; the review mode; the lane ceiling | idea-to-spec, scope-change, spec-to-plan, plan-to-code, quick-change, change-reviewer |
| `code-conventions.md` | file header, concurrency model, subsystem maps | spec-to-plan, plan-to-code, explain |
| `testing-principles.md` | what a good test looks like (sizes, state-not-interaction, doubles ladder) | spec-to-plan, plan-to-code, change-reviewer, troubleshoot |
| `observability.md` | logging/metrics/tracing/alerting bar + pre-launch gate | idea-to-spec, spec-to-plan, change-reviewer |
| `api-conventions.md` | API design defaults - error shape, additive-first, pagination, consumer contracts, compatibility policy | idea-to-spec, quick-change, spec-to-plan, change-reviewer |
| `accessibility.md` | the a11y bar for user-facing work (WCAG 2.1 AA default) | idea-to-spec, spec-to-plan, change-reviewer |
| `performance.md` | budgets + keep-or-revert protocol + attempt ledger | spec-to-plan, change-reviewer |
| `adr.md` | decision-record convention - a kit rule: every lasting user-decided fork gets one (`conventions/artifacts.md`) | spec-to-plan, change-reviewer, idea-to-spec, scope-change, troubleshoot |
| `glossary.md` | points at the terms file: terms resolved with the user - what each is, the synonyms it rejects, enforcement, who, when; survives the `plans/` clear | scope-change, idea-to-spec, change-reviewer, spec-to-plan, troubleshoot |
