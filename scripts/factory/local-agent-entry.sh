#!/usr/bin/env bash
# Inside the local agent container (scripts/factory/local-agent.sh, spec §7 step 19): what the agent-step
# action (.github/actions/agent-step) does on the runner, on a copy of the repository.
#
#   bash /factory/in/entry.sh PROMPT_FILE SCHEMA_FILE INPUT_DIR COMMIT_REQUIRED BRANCH MUST_READ
#
# /factory/in holds repo.bundle, inputs/ and, with --prompt, prompt.md; results go to /factory/out.
# Exit: the agent step's (0 passed, 1 failed), 2 set-up failure.

set -euo pipefail
# A failing set-up command exits 2, not its own code: 1 means the agent step failed.
trap 'exit 2' ERR

prompt_file="$1" schema_file="$2" input_dir="$3" commit_required="$4" branch="$5" must_read="$6"
in=/factory/in
out=/factory/out
mkdir -p "$out"
setup_failed() { echo "local agent: set-up failed: $*" >&2; exit 2; }

# Spec §6 item 6: no GitHub credential of any kind came in.
# grep reads all of env (no -q): an early exit could kill env and skip the check under pipefail.
github_vars="$(env | grep -oE '^(GH_|GITHUB_)[A-Za-z0-9_]*' || true)"
[[ -z "$github_vars" ]] || setup_failed "a GitHub variable is set: $(echo "$github_vars" | tr '\n' ' ')"

# The copy, with no remote: the commit checked out on the host as BRANCH, and main.
git init -q /work
git fetch -q "$in/repo.bundle" HEAD || setup_failed "fetching the copy"
git checkout -q -b "$branch" FETCH_HEAD
main_ref="$(git bundle list-heads "$in/repo.bundle" | awk '$2 != "HEAD" { print $2; exit }')"
if [[ -n "$main_ref" ]]; then
  git fetch -q "$in/repo.bundle" "$main_ref:refs/heads/main" || setup_failed "fetching main"
fi
[[ -z "$(git remote)" ]] || setup_failed "the copy has a git remote"

# As the action's Prepare step: commits through the pre-commit hook, author factory-agent.
git config user.name factory-agent
git config user.email factory-agent@users.noreply.github.com
git config core.hooksPath .githooks
base_sha="$(git rev-parse HEAD)"

echo "local agent: installing and restoring (npm ci, dotnet restore, dotnet tool restore)"
(cd src/NetCoreAngularApp.Template.Client && npm ci --ignore-scripts --no-audit --no-fund --loglevel=error \
  && npx --no-install allow-scripts run >/dev/null) \
  || setup_failed "npm ci"
dotnet restore ./NetCoreAngularApp.Template.sln --verbosity quiet || setup_failed "dotnet restore"
dotnet tool restore >/dev/null || setup_failed "dotnet tool restore"
[[ -z "$(git status --porcelain)" ]] || setup_failed "the tree is dirty after restore: $(git status --porcelain)"

# Step outputs and summary land in files here, not in a runner.
export GITHUB_OUTPUT="$out/step-output.txt" GITHUB_STEP_SUMMARY="$out/summary.md"
: >"$GITHUB_OUTPUT"
: >"$GITHUB_STEP_SUMMARY"

echo "local agent: running the agent step"
trap - ERR
status=0
PROMPT_FILE="$prompt_file" SCHEMA_FILE="$schema_file" INPUT_DIR="$input_dir" OUT_DIR="$out" \
  CLAUDE_BIN="$(command -v claude)" GIT_BIN="$(command -v git)" COMMIT_REQUIRED="$commit_required" MUST_READ="$must_read" \
  node scripts/factory/agent-step.ts run || status=$?

# As the action's capture step, plus the commits as a bundle the host can fetch.
git format-patch --stdout "$base_sha..HEAD" >"$out/work.patch"
git status --porcelain >"$out/status.txt"
if [[ "$(git rev-parse HEAD)" != "$base_sha" ]]; then
  git bundle create -q "$out/work.bundle" "$base_sha..HEAD"
fi
exit "$status"
