# Definition-of-Done closing actions

Per-step closing actions each skill runs when its work completes (kit `CONVENTIONS.md`). Absent entries no-op - list only the steps where your platform hooks in.

**Kept apart:** "DoD" here means closing actions; the merge quality floor is `change-reviewer`'s merge-readiness checklist; acceptance criteria belong to the work item.

**Disclosure:** a closing action that writes to a board or a PR carries the **AI-assisted** line (Knowledge: ticketing, Disclosure wording).

**ADRs are a kit rule, not a hook** (`conventions/artifacts.md`; convention in `adr.md`). A closing action here covers platform-specific ADR tooling only.

No closing actions (settled 2026-11-02, Orestis-Ierotheos Meikopoulos): GitHub Issues have no workflow states; the PR's `/closes #<n>` links the issue.

- **idea-to-spec:** omit
- **scope-change:** omit
- **spec-to-plan:** omit
- **plan-to-code:** omit
- **quick-change:** omit
- **change-reviewer:** omit
- **poc:** omit
- **troubleshoot:** omit
- **adlc-knowledge-bootstrap:** omit
