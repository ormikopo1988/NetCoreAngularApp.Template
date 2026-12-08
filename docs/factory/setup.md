# Factory platform set-up

One-time set-up the owner follows by hand ([spec](spec.md) §3, §6, §7 step 10). Nothing here is automated: every step needs the repository admin. Do the sections in order; each ends with a **Check** that proves it.

Two repositories are involved:

| Name below | Repository | When |
| --- | --- | --- |
| `$T` (trial) | `ormikopo1988/NetCoreAngularApp.Template-trial` | Now (step 10) |
| `$R` (this one) | `ormikopo1988/NetCoreAngularApp.Template` | At publish (step 26, #43) |

Run the commands in Git Bash from a clone of this repository, signed in with `gh auth login` as the owner. The token needs the `workflow` scope, because pushing `.github/workflows/*` over HTTPS is refused without it: `gh auth status` lists it under Token scopes (seen 2026-12-08), else run `gh auth refresh -s workflow`. Set the names once per shell:

```bash
T=ormikopo1988/NetCoreAngularApp.Template-trial
R=ormikopo1988/NetCoreAngularApp.Template
```

## 1. Trial repository

A **public** copy of this repository whose default branch is `factory`. GitHub runs issue, label, comment and schedule workflows only from the default branch, so every factory run is proven there before anything reaches `main` here (spec §7 branch strategy).

Public, not private (decided 2026-12-08, #25): rulesets on a private repository of a personal account need GitHub Pro; on Free they work only on public repositories (read, GitHub Docs "About rulesets"). The code is already public here, so a public copy exposes nothing new. It does mean outsiders can open issues and fork PRs on the trial repository too; the trust guards (step 14) apply there the same way.

Create it with only the `factory` branch, so the first push makes `factory` the default branch:

```bash
gh repo create "$T" --public --description "Factory trial copy of NetCoreAngularApp.Template (default branch: factory)"
git remote add trial "https://github.com/$T.git"
git fetch origin
git push trial origin/factory:refs/heads/factory
gh repo edit "$T" --default-branch factory --enable-wiki=false --enable-projects=false
```

Disable the workflows that do not belong in the trial (GitHub Pages and the Azure deploy):

```bash
gh workflow disable jekyll-gh-pages.yml --repo "$T"
gh workflow disable azure-dev.yml --repo "$T"
```

Right after the first push these fail with `HTTP 404: workflow ... not found on the default branch`: GitHub had not registered the workflows yet (seen 2026-12-08, `gh api "repos/$T/actions/workflows"` returned 0). Neither can run meanwhile (the trial has no `main` for Jekyll's push trigger; the Azure deploy is `workflow_dispatch` only), so run the two lines again after the next mirror push.

**Keep it in step with `factory`.** After every merge into `factory` here:

```bash
git fetch origin && git push trial origin/factory:refs/heads/factory
```

The push is a fast-forward only while nothing is merged into the trial's `factory` directly. Proof PRs in the trial are closed, never merged. If one was merged by mistake, `git push --force-with-lease trial origin/factory:refs/heads/factory` resets the trial to this repository's `factory` (it discards the trial-only commits). When the trial ruleset lands (#62), add the Repository admin role to its bypass list so these mirror pushes go through.

**Check**: `gh repo view "$T" --json visibility,defaultBranchRef --jq '"\(.visibility) \(.defaultBranchRef.name)"'` prints `PUBLIC factory`, and these two lines print the same SHA:

```bash
git rev-parse origin/factory
git ls-remote trial refs/heads/factory | cut -f1
```

## 2. GitHub App

The factory's writing identity (spec §3 "Identity for writes", §6 item 5). Its PRs are authored by `<app>[bot]`, so the owner's approval is a real review.

Create it at **Settings → Developer settings → GitHub Apps → New GitHub App** (on the owner's personal account):

| Field | Value |
| --- | --- |
| GitHub App name | `ormikopo1988-factory` (globally unique; if taken, pick another and record it in section 8) |
| Homepage URL | `https://github.com/ormikopo1988/NetCoreAngularApp.Template` |
| Callback URL, Setup URL, device flow | Empty, off |
| Webhook → Active | **Off** (the workflows mint tokens; nothing listens for webhooks) |
| Repository permissions | **Actions: Read and write** (dispatch), **Contents: Read and write**, **Issues: Read and write**, **Pull requests: Read and write**, Metadata: Read-only (mandatory). Every other one: No access |
| Never grant | **Workflows**, **Administration** (the App must not edit `.github/workflows/**` or rulesets) |
| Organization, account permissions | None |
| Subscribe to events | None |
| Where can this GitHub App be installed? | **Only on this account** |

Then, on the App's page:

1. **About → App ID**: note the number (secret in section 4).
2. **Private keys → Generate a private key**: a `.pem` file downloads. It goes into a secret in section 4, then delete the local file.

**Check**: the App's **Permissions & events** page lists exactly the four read-and-write permissions above plus Metadata read, and no events.

## 3. Install the App

**Install App → Install** next to the owner's account → **Only select repositories** → the trial repository `$T`. Not this repository yet: it is added at step 26 (#43) through the same page, **Configure → Repository access**.

**Check**: `$T` → **Settings → GitHub Apps** lists the App. `$R` → **Settings → GitHub Apps** does not (until step 26).

## 4. Secrets and variable

The App's id and key as secrets, the trusted-sender list as a variable (spec §6 item 1; `4105189` is the owner's GitHub user id, `gh api users/ormikopo1988 --jq .id`). The trial repository also needs the model token for the agent step (step 13; beyond step 10's list, set now so the trial is complete); create it with `claude setup-token`.

```bash
gh secret set FACTORY_APP_ID --repo "$T" --body "<App ID from section 2>"
gh secret set FACTORY_APP_PRIVATE_KEY --repo "$T" < "<path to the downloaded .pem>"
gh secret set CLAUDE_CODE_OAUTH_TOKEN --repo "$T"   # prompts; paste the token
gh variable set FACTORY_TRUSTED_IDS --repo "$T" --body "4105189"
```

Then delete the `.pem` file. If the key is lost, generate a new one on the App page, set the secret again and delete the old key there.

`SONAR_TOKEN` and `SNYK_TOKEN` are not needed in the trial: `build.yml` skips those steps when they are unset.

At step 26 run the two `FACTORY_APP_*` lines and the `FACTORY_TRUSTED_IDS` line with `--repo "$R"`. Skip the `CLAUDE_CODE_OAUTH_TOKEN` line there: the secret already exists, and re-setting it replaces the live token.

**Check**: `gh secret list --repo "$T"` lists `CLAUDE_CODE_OAUTH_TOKEN`, `FACTORY_APP_ID`, `FACTORY_APP_PRIVATE_KEY`; `gh variable get FACTORY_TRUSTED_IDS --repo "$T"` prints `4105189`.

## 5. Trigger labels

Created by hand so their existence is the owner's decision; workflows only add and remove them (spec §5). State labels (`agent:in-progress`, `agent:blocked`, `agent:queued`, `factory:retro`, `factory:alarm`, `chain:<n>`) are created by the tickets that introduce them.

```bash
gh label create agent:review         --repo "$T" --color 1D76DB --description "Factory: review this PR"
gh label create agent:implement      --repo "$T" --color 0E8A16 --description "Factory: implement this issue as a draft PR"
gh label create agent:explore        --repo "$T" --color 5319E7 --description "Factory: explore this issue and post findings"
gh label create agent:implement-spec --repo "$T" --color FBCA04 --description "Factory: decompose this spec and queue its children"
gh label create agent:tracer         --repo "$T" --color C5DEF5 --description "Factory: tracer run, no agent (scaffolding until review lands)"
```

At step 26 run the same five lines with `--repo "$R"`. `gh label create` fails on a label that already exists; add `--force` to update it instead.

Beyond step 10's list: the trial repository also needs the triage labels `ready` and `needs-a-human`, which this repository already has (explore ends on them; `docs/agents/triage-labels.md`):

```bash
gh label create ready         --repo "$T" --color 0E8A16 --description "Ready for an agent"
gh label create needs-a-human --repo "$T" --color B60205 --description "Requires human decision or implementation"
```

**Check**: `gh label list --repo "$T" --search agent: --json name --jq '.[].name'` prints the five `agent:` labels.

## 6. Actions settings

The built-in `GITHUB_TOKEN` stays read-only and cannot approve or create PRs; every write goes through the App (spec §3 product facts, §6 item 6).

In `$T` (and `$R`, already set): **Settings → Actions → General → Workflow permissions**: **Read repository contents and packages permissions**, and **Allow GitHub Actions to create and approve pull requests** unchecked.

**Check**, for both repositories:

```bash
gh api "repos/$T/actions/permissions/workflow"
gh api "repos/$R/actions/permissions/workflow"
```

Each prints `{"default_workflow_permissions":"read","can_approve_pull_request_reviews":false}` (`$R` seen 2026-12-08).

## 7. Outsider account

A second identity that is **not** the owner, not a collaborator and not in `FACTORY_TRUSTED_IDS`, used to prove the trust guards refuse it: the `@claude` gate (step 5), a refused outsider label or comment and an outsider edit after the trigger (step 25), a fork PR (step 22).

GitHub's Terms of Service allow one free personal account per person, plus one free **machine account** "used exclusively for performing automated tasks" (read, GitHub Terms of Service B.3). The outsider is that machine account (decided 2026-12-08, #25). Use it only for the factory proofs, from scripted `gh` calls where possible; a hand-typed comment in a proof is a grey area of that wording, a known limit.

1. Sign up a new account with its own email address (for example a `+factory` alias of the owner's address, if the mail provider supports it), a login such as `<owner>-factory-outsider`, and two-factor authentication on.
2. Do **not** add it as a collaborator to `$T` or `$R`, and never add its id to `FACTORY_TRUSTED_IDS`.
3. In a separate `gh` config so the owner's login is untouched: `GH_CONFIG_DIR=~/.config/gh-outsider gh auth login`. Proof scripts run as the outsider with that `GH_CONFIG_DIR`.

The step 5 proof (`@claude` skipped) runs on `$R`, because `claude.yml` is on `main` here; the other proofs run on `$T`.

When the proofs are done (step 25 for `$T`, step 26 for `$R`), sign the outsider out and delete its config, so no live token stays on disk: `GH_CONFIG_DIR=~/.config/gh-outsider gh auth logout && rm -rf ~/.config/gh-outsider`.

**Check**: `GH_CONFIG_DIR=~/.config/gh-outsider gh api user --jq .id` prints an id other than `4105189`, and neither `gh api "repos/$T/collaborators" --jq '.[].login'` nor `gh api "repos/$R/collaborators" --jq '.[].login'` lists the outsider.

## 8. Record

Fill in after set-up (none of these is secret):

| Item | Value |
| --- | --- |
| App name | |
| App installed on | `$T` (date: ) ; `$R` (step 26, date: ) |
| Trial repository | `https://github.com/ormikopo1988/NetCoreAngularApp.Template-trial` |
| Outsider account login | |

Then tick #25's acceptance criteria and start #62 (the trial ruleset).
