# Factory platform set-up

One-time set-up the owner follows by hand ([spec](spec.md) §3, §6, §7 step 10). Everything happens on this repository; there is no trial repository (spec §7 branch strategy, revised 2026-12-08). Every step needs the repository admin. Do the sections in order; each ends with a **Check** that proves it.

Run the commands in Git Bash, signed in with `gh auth login` as the owner. Set the repository once per shell:

```bash
R=ormikopo1988/NetCoreAngularApp.Template
```

## 1. GitHub App

The factory's writing identity (spec §3 "Identity for writes", §6 item 5). Its PRs are authored by `<app>[bot]`, so the owner's approval is a real review.

Create it at **Settings → Developer settings → GitHub Apps → New GitHub App** (on the owner's personal account):

| Field | Value |
| --- | --- |
| GitHub App name | `ormikopo1988-factory` (globally unique; free on 2026-12-08; if taken, pick another and record it in section 7) |
| Homepage URL | `https://github.com/ormikopo1988/NetCoreAngularApp.Template` |
| Callback URL, Setup URL, device flow | Empty, off |
| Webhook → Active | **Off** (the workflows mint tokens; nothing listens for webhooks) |
| Repository permissions | **Actions: Read and write** (dispatch), **Contents: Read and write**, **Issues: Read and write**, **Pull requests: Read and write**, Metadata: Read-only (mandatory). Every other one: No access |
| Never grant | **Workflows**, **Administration** (the App must not edit `.github/workflows/**` or rulesets) |
| Organization, account permissions | None |
| Subscribe to events | None |
| Where can this GitHub App be installed? | **Only on this account** |

Then, on the App's page:

1. **About → App ID** and **Client ID**: note both (secrets in section 3). Tokens are minted with the Client ID (`actions/create-github-app-token` v3 deprecates `app-id`); the App ID signs App JWTs (the tracer's permission probe used one until #29 removed it; no workflow reads `FACTORY_APP_ID` today).
2. **Private keys → Generate a private key**: a `.pem` file downloads. It goes into a secret in section 3, then delete the local file.

**Check**: the App's **Permissions & events** page lists exactly the four read-and-write permissions above plus Metadata read, and no events.

## 2. Install the App

**Install App → Install** next to the owner's account → **Only select repositories** → `ormikopo1988/NetCoreAngularApp.Template`. Never **All repositories**.

**Check**: **Settings → GitHub Apps** of this repository lists the App, and the App's **Install App → Configure** page shows this repository only.

## 3. Secrets and variable

The App's id and key as secrets, the trusted-sender list as a variable (spec §6 item 1; `4105189` is the owner's GitHub user id, `gh api users/ormikopo1988 --jq .id`). The model token `CLAUDE_CODE_OAUTH_TOKEN` already exists here (set 2026-04-10, used by `claude.yml`); do not set it again, that replaces the live token.

```bash
gh secret set FACTORY_APP_ID --repo "$R" --body "<App ID from section 1>"
gh secret set FACTORY_APP_CLIENT_ID --repo "$R" --body "<Client ID from section 1>"
gh secret set FACTORY_APP_PRIVATE_KEY --repo "$R" < "<path to the downloaded .pem>"
gh variable set FACTORY_TRUSTED_IDS --repo "$R" --body "4105189"
```

The implement task hands its PR to review by labelling it as the App, so the review gate also reads the App's bot user id (spec §5 Review trigger, #30; trusted only to label `agent:review` on its own PR, never added to `FACTORY_TRUSTED_IDS`):

```bash
gh variable set FACTORY_APP_BOT_ID --repo "$R" --body "$(gh api 'users/<app-slug>%5Bbot%5D' --jq .id)"   # 366513017
```

Then delete the `.pem` file. If the key is lost, generate a new one on the App page, set the secret again and delete the old key there.

**Check**: `gh secret list --repo "$R"` lists `CLAUDE_CODE_OAUTH_TOKEN`, `FACTORY_APP_ID`, `FACTORY_APP_CLIENT_ID`, `FACTORY_APP_PRIVATE_KEY`; `gh variable get FACTORY_TRUSTED_IDS --repo "$R"` prints `4105189`; `gh variable get FACTORY_APP_BOT_ID --repo "$R"` prints `366513017`.

## 4. Trigger labels

Created by hand so their existence is the owner's decision; workflows only add and remove them (spec §5). The triage labels `ready` and `needs-a-human` exist already (`docs/agents/triage-labels.md`). State labels (`agent:in-progress`, `agent:blocked`, `factory:alarm`) are created by the tickets that introduce them; `agent:queued`, `spec:<n>` and `chain:<n>` are created by the decompose and queue runs that first apply them (#39), and `factory:retro` by the first retro run that opens a PR (#40).

```bash
gh label create agent:review         --repo "$R" --color 1D76DB --description "Factory: review this PR"
gh label create agent:implement      --repo "$R" --color 0E8A16 --description "Factory: implement this issue as a draft PR"
gh label create agent:explore        --repo "$R" --color 5319E7 --description "Factory: explore this issue and post findings"
gh label create agent:implement-spec --repo "$R" --color FBCA04 --description "Factory: decompose this spec and queue its children"
```

`gh label create` fails on a label that already exists; add `--force` to update it instead.

**Check**: `gh label list --repo "$R" --search agent: --json name --jq '.[].name'` lists the four trigger labels above (state labels such as `agent:in-progress` show too). `agent:tracer` was created here for the tracer scaffolding and deleted with it (#29).

## 5. Actions settings

The built-in `GITHUB_TOKEN` stays read-only and cannot approve or create PRs; every write goes through the App (spec §3 product facts, §6 item 6).

**Settings → Actions → General → Workflow permissions**: **Read repository contents and packages permissions**, and **Allow GitHub Actions to create and approve pull requests** unchecked.

**Check**: `gh api "repos/$R/actions/permissions/workflow"` prints `{"default_workflow_permissions":"read","can_approve_pull_request_reviews":false}` (seen 2026-12-08).

## 6. Outsider account

A second identity that is **not** the owner, not a collaborator and not in `FACTORY_TRUSTED_IDS`, used to prove the trust guards refuse it: the `@claude` gate (step 5), a refused outsider label or comment and an outsider edit after the trigger (step 25), a fork PR (step 22). Not needed before step 14; create it when the first of those proofs comes up.

GitHub's Terms of Service allow one free personal account per person, plus one free **machine account** "used exclusively for performing automated tasks" (read, GitHub Terms of Service B.3). The outsider is that machine account (decided 2026-12-08, #25). Use it only for the factory proofs, from scripted `gh` calls where possible; a hand-typed comment in a proof is a grey area of that wording, a known limit (spec §6).

1. Sign up a new account with its own email address (for example a `+factory` alias of the owner's address, if the mail provider supports it), a login such as `<owner>-factory-outsider`, and two-factor authentication on.
2. Do **not** add it as a collaborator, and never add its id to `FACTORY_TRUSTED_IDS`.
3. In a separate `gh` config so the owner's login is untouched: `GH_CONFIG_DIR=~/.config/gh-outsider gh auth login`. Proof scripts run as the outsider with that `GH_CONFIG_DIR`.

When the proofs are done (step 25), sign the outsider out and delete its config, so no live token stays on disk: `GH_CONFIG_DIR=~/.config/gh-outsider gh auth logout && rm -rf ~/.config/gh-outsider`.

**Check**: `GH_CONFIG_DIR=~/.config/gh-outsider gh api user --jq .id` prints an id other than `4105189`, and `gh api "repos/$R/collaborators" --jq '.[].login'` does not list the outsider.

## 7. Record

Fill in after set-up (none of these is secret):

| Item | Value |
| --- | --- |
| App name | `ormikopo1988-factory` (bot login `ormikopo1988-factory[bot]`) |
| App installed on (date) | 2026-12-08 |
| Outsider account login | |

Then tick #25's acceptance criteria and start #62 (the ruleset).
