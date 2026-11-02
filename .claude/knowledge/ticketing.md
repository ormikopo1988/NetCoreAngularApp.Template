# Ticketing & design tooling

How scope-change reads work items (normalization walks every field of the item *and its parent story*), which branch work integrates into, and how change-reviewer links and creates the PR.

- **Work-item system:** GitHub Issues, `ormikopo1988/NetCoreAngularApp.Template`; read with `gh issue view <n> --comments` (gh authenticated) or a paste. Templates: `.github/ISSUE_TEMPLATE/` (bug, feature).
- **Parent-story convention:** none - the issue itself holds the acceptance criteria.
- **Designs/attachments:** none in use; images in issue bodies are links the agent can't open - ask for a description.
- **Integration branch:** `main` (`git remote show origin` -> HEAD branch, 2026-11-02); CI and deploy trigger on it.
- **PR linking:** `/closes #<n>` line from `.github/pull_request_template.md`.
- **PR creation:** after the user's yes: `git push -u origin <branch>`, then `gh pr create --base main --draft --title "<title>" --body-file <PR.md>`; body follows the PR template headings; cap 65,536 characters; no attachments - artifacts linked from the body.
- **Disclosure wording:** kit default - **AI-assisted:** <kit>/<skill>@<version>; reviewed by <name>
