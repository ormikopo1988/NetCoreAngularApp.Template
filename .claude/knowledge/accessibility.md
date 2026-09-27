# Accessibility

The a11y bar for user-facing work.

Generic bar: kit default (`conventions/bars/accessibility.md`) - WCAG 2.1 AA checklist, live regions, anti-patterns. The specifics below bind over it.

## Platform specifics (fill in)

- **Standard owed:** WCAG 2.1 AA - target; not audited today.
- **Audit tooling:** `npm run lint` (angular-eslint `templateAccessibility` rules, CI) - static only; no axe/Lighthouse runtime audit (gap) - reviewer walks the generic checklist on UI diffs.
- **Design-system coverage:** none - no shared components (design-system: not applicable).
- **Sensor:** `clientLint -> 0 errors` (angular-eslint `templateAccessibility`, static only).
- **House deviations from the generic bar:** none.
