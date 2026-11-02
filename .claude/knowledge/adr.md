# ADRs - architecture decision records

The durable trail for decisions: the kit clears `plans/` after merge, and a plan's Fork Decisions go with it. Kit rule and its bar - expensive to reverse **and** surprising without context: `conventions/artifacts.md`. Written by `spec-to-plan` when the plan is approved, refreshed by `change-reviewer` when a review changes it, checked at SHIP before `plans/` is cleared.

**Match the existing convention first.** An established ADR scheme in the repo - directory, numbering, format, tooling - wins: continue its sequence and headings; never restart at 001 or start a second scheme; conflicting evidence is surfaced, not resolved silently.

**Default shape** (no convention): `docs/adr/NNNN-<slug>.md`, one paragraph - title, 1-3 sentences of context, decision, why; **Status**, **Considered options**, **Consequences** only where they add value.

**Lifecycle:** never delete an ADR - a changed decision gets a new one that supersedes the old. Proposed becomes Accepted on the human's approval (plan GATE, review sign-off), never before.

## Platform specifics (fill in)

- **Convention:** `docs/adr/NNNN-slug.md`, next `0003`; mirror `docs/adr/0002-forecast-place-key.md` (Status line with name and date). No tooling.

Decisions live elsewhere -> this body becomes `Not applicable: <why, where they live>`.
