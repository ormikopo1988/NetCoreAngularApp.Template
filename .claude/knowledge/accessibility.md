# Accessibility

The a11y bar for user-facing work - the concern-set gate for any change with a UI. Consulted at spec (concerns), planning, and review.

Generic bar: kit default (`conventions/bars/accessibility.md`) - WCAG 2.1 AA checklist, live regions, anti-patterns. The specifics below bind over it.

## Platform specifics (fill in)

- **Standard owed:** WCAG 2.1 AA (kit default; no regulatory mandate found) - target state beyond the lint gate
- **Audit tooling:** `npm run lint` (angular-eslint `templateAccessibility`, `eslint.config.js`), in CI - the only enforced gate; no axe/Lighthouse/screen-reader pass
- **Design-system coverage:** none (design-system)
- **House deviations from the generic bar:** none
