# Skills

Claude Code skills for agents working in this repository, including unattended factory runs. Each folder is one skill (`SKILL.md` plus the files it reads).

| Skill | What it does | Source |
| --- | --- | --- |
| `tdd` | Test-first, red-green-refactor | `mattpocock-skills` 1.3.1, `skills/engineering/tdd` |
| `implement` | Work an issue: fetch it, build with `tdd`, review with `code-review`, commit | `mattpocock-skills` 1.3.1, `skills/engineering/implement` |
| `code-review` | Two-axis review of a diff: standards and spec | `mattpocock-skills` 1.3.1, `skills/engineering/code-review` |

Copied unchanged from the `mattpocock-skills` plugin (MIT, `LICENSE` in this folder); the plugin's `agents/openai.yaml` files are left out. The skills read the repository's setup from `CLAUDE.md` (tracker, labels, domain docs under `docs/agents/`).

## Pinned by hash

`SHA256SUMS` holds the SHA-256 of every file here (carriage returns removed). `scripts/check-skills.sh` (check id `skills`) fails on a file with no pin, a file that differs from its pin, and a pin whose file is gone. The folder is a protected path (`docs/factory/spec.md` §6 item 8): a factory run cannot change a skill or its pin. A human PR can change both together (`--pin`), so there the check catches a forgotten pin, not tampering: read skill diffs in review.

To change a skill: edit it, read the diff, then run `scripts/check-skills.sh --pin` and commit both.
