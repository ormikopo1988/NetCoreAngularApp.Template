# Performance

The performance bar and the discipline for changing it. Consulted when the concern gate applies (spec/plan) and at review (change-reviewer's PR-level pass).

Generic bar: kit default (`conventions/bars/performance.md`) - keep-or-revert protocol, frontend and backend checklists. The specifics below bind over it.

## Platform specifics (fill in)

- **Budgets:** client bundle via `angular.json` budgets - initial 500kb warn / 1mb error, component style 2kb / 4kb, enforced by `npm run build`. API latency: no budget (no NFR doc in repo); known cost: first read of a place, and first after `StaleAfterMinutes`, pays Open-Meteo latency (ADR 0001). Data scale: 7 rows per distinct location key.
- **Measurement tooling:** `npm run build` (budgets); Application Insights request durations (observability). No load-test tooling - gap if a budget is ever set.
- **Attempt ledger home:** a `## Performance` section in the PR description
- **House deviations from the generic bar:** none
