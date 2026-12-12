# Factory baseline

Month-1 measurement for the software factory ([spec](spec.md) §1, §7 step 4). Append one line per factory PR to the log below during month 1; step 17 measures month 1 against §1 using it.

## Baseline (2026-12-05)

Counted on `main` at `97bf92e` (`gh issue list`, `gh pr list`).

| Measure | Value |
| --- | --- |
| Issues ever filed | 0 |
| Pull requests | 9 (all opened and merged by the owner) |
| PRs written by an agent through the tracker | 0 |

3 commits by `claude[bot]` exist, from ad-hoc `@claude` mentions; they are not factory PRs.

## Stop rule

The baseline is zero by construction, so the first month is the measurement. If, after 4 issues labelled `agent:implement`, fewer than 1 resulting PR is mergeable with review edits only, stop before building explore, decompose/queue and retro (§7 steps 21, 23, 24): sharpen the standards and checks from the failed attempts, then try 4 more.

## Month-1 success bar

- The owner files at least 4 issues labelled `agent:implement`.
- At least 2 factory PRs merge with only review edits (no rewrite), each costing the owner under 30 minutes, counted from PR history and the log below.

Meeting the bar opens the throttle: explore may label easy calls `agent:implement` directly instead of `ready`, and the next task in the build order starts.

## PR log

One line per factory PR. Proof runs (an issue filed to prove a factory step) say `proof` in the Issue column and do not count toward the stop rule. Retro PRs (label `factory:retro`) are factory PRs too: their Issue column says `retro of #<PR>`, and they do not count toward the stop rule either (decided by the owner 2026-12-11, #40). `?`: not recorded yet. Columns:

- **PR**, **Issue**: links (`#n`).
- **Merged?**: `yes`, `no` (closed unmerged), or `open`.
- **Rewrite?**: `no` if merged with review edits only; `yes` if the owner rewrote the change.
- **Owner minutes**: owner time spent on the PR, reading through merge.
- **Throttled?**: `yes` if the run or the owner's own use hit subscription usage limits (§8); note the event in the row.

| PR | Issue | Merged? | Rewrite? | Owner minutes | Throttled? |
| --- | --- | --- | --- | --- | --- |
| #90 | #89 (proof, #30) | yes | no | ? | ? |
| #94 | #93 (proof, #30) | yes | no | ? | ? |
| #97 | #96 (proof, #30) | yes | no | ? | ? |
| #106 | #104 (proof, #88) | yes | no | ? | ? |
| #137 | #134 (proof, #39) | yes | no | ? | ? |
| #138 | #135 (proof, #39) | yes | no | ? | ? |
| #143 | #142 (proof, #40) | yes | no | ? | ? |
| #146 | #145 (proof, #40) | yes | no | ? | ? |
| #154 | #152 (proof, #140) | yes | no | ? | ? |
| #155 | #151 (proof, #140) | yes | no | ? | ? |
| #156 | #153 (proof, #140) | yes | no | ? | ? |
