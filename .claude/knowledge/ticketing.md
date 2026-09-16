# Ticketing & design tooling

- **Work-item system:** GitHub Issues, `ormikopo1988/NetCoreAngularApp.Template`; read via `gh issue view <n>`. Agents read and link only - never comment, label, or change state.
- **Parent-story convention:** none; criteria live in the issue body (`.github/ISSUE_TEMPLATE/`).
- **Designs/attachments:** none; images in issues -> ask the user.
- **Integration branch:** `main` (`git remote show origin` HEAD, 2026-09-16).
- **PR linking:** `/closes #<n>` per `.github/pull_request_template.md`.
- **PR creation:** after the user's yes: `gh pr create --base main --draft --title "<title>" --body-file <PR.md>`, body following the PR template.
- **Disclosure wording:** kit default - **AI-assisted:** <kit>/<skill>@<version>; reviewed by <name>.
