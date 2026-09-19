# ADRs - architecture decision records

The durable trail for decisions: the kit clears `plans/` after merge, so a decision that lives only in a plan's Fork Decisions is gone once the PR merges. Kit rule (`conventions/artifacts.md`): **every fork a user decided with lasting effect gets an ADR** - written by `spec-to-plan` when the plan is approved, refreshed by `change-reviewer` when a review changes it, checked at SHIP before `plans/` is cleared. Lasting effect means expensive to reverse: schema shape, auth strategy, API architecture, a platform commitment, a cutover pattern.

**Match the existing convention first.** An established ADR scheme in the repo - directory, numbering, format, tooling - wins: continue its sequence and headings; never restart at 001 or start a second scheme; conflicting evidence is surfaced, not resolved silently.

**Default shape** (no convention): `docs/adr/NNNN-<slug>.md`, one paragraph - title, 1-3 sentences of context, decision and why; **Status**, **Considered options**, **Consequences** only where they add value.

**Lifecycle:** never delete an ADR - a changed decision gets a new one that supersedes the old. Proposed becomes Accepted on the human's approval (plan GATE, review sign-off), never before.

## Platform specifics (fill in)

- **Convention:** default above; no ADR written yet. Adopted 2026-09-16.
