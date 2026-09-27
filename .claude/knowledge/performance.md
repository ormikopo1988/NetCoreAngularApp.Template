# Performance

The performance bar and the discipline for changing it.

Generic bar: kit default (`conventions/bars/performance.md`) - keep-or-revert protocol, frontend and backend checklists. The specifics below bind over it.

## Platform specifics (fill in)

- **Budgets:** client production bundle - initial warn 500kb / error 1mb, any component style warn 2kb / error 4kb (`angular.json` budgets, enforced by `npm run build`). Backend: none declared (no NFR docs) - target.
- **Measurement tooling:** `npm run build` budget output only. No profiler, load test or RUM - gap; k6 is the candidate if an API budget is set.
- **Attempt ledger home:** PR description section "Performance attempts".
- **Sensor:** `clientBuild -> angular.json budgets` (initial error 1mb, component style error 4kb).
- **House deviations from the generic bar:** none.
