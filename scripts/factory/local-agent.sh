#!/usr/bin/env bash
# Local agent loop (docs/factory/spec.md §7 step 19, #33): the agent step of a factory run, in a Docker
# container on this machine, to try a prompt change without a run on GitHub.
#
#   scripts/factory/local-agent.sh TASK INPUTS [--prompt FILE] [--out DIR]
#
#   TASK      implement | review | explore | decompose | retro | test (the prompt, schema and commit rule of that workflow's agent step)
#   INPUTS    the input files: a run's agent-inputs artifact,
#               gh run download <run id> -n agent-inputs -D <dir>
#             or, for implement and test, a folder with issue.md and comments.md written by hand (explore:
#             issues.md and open-issues.md; decompose: spec.md and comments.md; retro: pr.md, pr.diff,
#             issue.md, reviews.md, comments.md and transcripts/; test:
#             factory-agent-step.yml uploads no artifact)
#   --prompt  try this prompt file instead of the task's prompt in the commit
#   --out     where the results go (default: a new folder under the temp folder)
#
# The container gets a copy of the commit checked out here (HEAD, plus main for the secrets check) as a git
# bundle: no git remote, no GitHub credential, only the model token CLAUDE_CODE_OAUTH_TOKEN (`claude
# setup-token`) from this shell. Uncommitted changes are not copied. The image pins .NET (global.json), the
# Claude Code CLI (.github/actions/agent-step/action.yml) and gitleaks (scripts/check-secrets.sh) as the runner
# does. Then `scripts/factory/agent-step.ts run`, the runner's own code: work pass, answer pass checked against
# the schema, commit and clean-tree check. The branch is agent/issue-<n>-local (n from the title of issue.md, or of
# issues.md's first issue), as
# the implement prompt expects. Review: check out the PR's head commit first; main stands in for its base.
#
# Results in --out: the transcript (work.out, answer.out, *.err), output.json, summary.md, work.patch,
# status.txt, and work.bundle when the agent committed (git fetch <out>/work.bundle HEAD:<branch>).
# Not as on the runner: no Docker in the container, so integration tests and ngtest cannot run (the
# prompts ask for --quick); network is open, as on the runner (spec §6 item 9).
# Exit: the agent step's (0 passed, 1 failed), 2 bad usage or set-up failure.

set -euo pipefail
# A failing set-up command exits 2, not its own code: 1 means the agent step failed.
trap 'exit 2' ERR

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

usage() { sed -n '2,/^[^#]/p' "${BASH_SOURCE[0]}" | sed -n 's/^# \{0,1\}//p'; }
die() { echo "local-agent.sh: $*" >&2; exit 2; }

task="" inputs="" prompt_override="" out=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    -h | --help) usage; exit 0 ;;
    --prompt) [[ $# -ge 2 ]] || die "--prompt needs a file"; prompt_override="$2"; shift 2 ;;
    --out) [[ $# -ge 2 ]] || die "--out needs a folder"; out="$2"; shift 2 ;;
    -*) die "unknown option '$1'" ;;
    *)
      if [[ -z "$task" ]]; then task="$1"; elif [[ -z "$inputs" ]]; then inputs="$1"; else die "too many arguments"; fi
      shift ;;
  esac
done
[[ -n "$task" ]] && [[ -n "$inputs" ]] || { usage >&2; exit 2; }
# Paths given relative to where the script was called from, before moving to the repository.
[[ -d "$inputs" ]] || die "no input folder $inputs"
inputs="$(cd "$inputs" && pwd)"
if [[ -n "$prompt_override" ]]; then
  [[ -f "$prompt_override" ]] || die "no prompt file $prompt_override"
  prompt_override="$(cd "$(dirname "$prompt_override")" && pwd)/$(basename "$prompt_override")"
fi
if [[ -n "$out" ]]; then
  mkdir -p "$out"
  out="$(cd "$out" && pwd)"
fi
cd "$ROOT"

# The runner's agent step for each task, one line each: local-agent.test.ts reads these lines and checks them
# against the workflows. must_read: a file of the input folder the agent must read in full (review only).
# schema=@inputs/<file>: made by the claim job, read from the downloaded artifact.
# inputs_sub: where the input files sit in the agent-inputs artifact; issue_file: the issue text there.
must_read=""
case "$task" in
  implement) workflow=factory-implement.yml prompt=scripts/factory/prompts/implement.md schema=scripts/factory/schemas/implement.schema.json inputs_sub=. issue_file=issue.md commit_required=true ;;
  review) workflow=factory-review.yml prompt=scripts/factory/prompts/review.md schema=@inputs/factory-review.schema.json inputs_sub=factory-input issue_file=issue.md commit_required=false must_read=standards.md ;;
  explore) workflow=factory-explore.yml prompt=scripts/factory/prompts/explore.md schema=scripts/factory/schemas/explore.schema.json inputs_sub=. issue_file=issues.md commit_required=false ;;
  decompose) workflow=factory-decompose.yml prompt=scripts/factory/prompts/decompose.md schema=scripts/factory/schemas/decompose.schema.json inputs_sub=. issue_file=spec.md commit_required=false ;;
  retro) workflow=factory-retro.yml prompt=scripts/factory/prompts/retro.md schema=scripts/factory/schemas/retro.schema.json inputs_sub=. issue_file=pr.md commit_required=false ;;
  test) workflow=factory-agent-step.yml prompt=scripts/factory/prompts/agent-step-test.md schema=scripts/factory/schemas/implement.schema.json inputs_sub=. issue_file=issue.md commit_required=true ;;
  *) die "unknown task '$task' (implement, review, explore, decompose, retro or test)" ;;
esac
echo "task $task: the agent step of .github/workflows/$workflow"

[[ -d "$inputs/$inputs_sub" ]] || die "no input folder $inputs/$inputs_sub"
[[ -f "$inputs/$inputs_sub/$issue_file" ]] || die "no $issue_file in $inputs/$inputs_sub"
case "$schema" in @inputs/*) [[ -f "$inputs/${schema#@inputs/}" ]] || die "no ${schema#@inputs/} in $inputs" ;; *) ;; esac
[[ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}" ]] || die "CLAUDE_CODE_OAUTH_TOKEN is not set (claude setup-token)"
docker info >/dev/null 2>&1 || die "Docker is not running"

# Pins, read from the commit that is copied in.
pin() {
  local file="$1" expression="$2"
  git show "HEAD:$file" | sed -n "$expression" | head -n 1
}
dotnet_sdk="$(pin global.json 's/.*"version": *"\([^"]*\)".*/\1/p')"
claude_code="$(pin .github/actions/agent-step/action.yml 's/.*@anthropic-ai\/claude-code-linux-x64@\([0-9.]*\).*/\1/p')"
gitleaks="$(pin scripts/check-secrets.sh 's/^IMAGE="zricethezav\/gitleaks:v\([0-9.]*\)"$/\1/p')"
[[ -n "$dotnet_sdk" ]] && [[ -n "$claude_code" ]] && [[ -n "$gitleaks" ]] || die "could not read the pins"

stage="$(mktemp -d)"
cid=""
cleanup() {
  [[ -z "$cid" ]] || docker rm -f "$cid" >/dev/null 2>&1 || true
  rm -rf "$stage"
}
trap cleanup EXIT

# The copy: HEAD, and main for the secrets check's merge base (origin/main when present, as on the runner).
mkdir -p "$stage/in/inputs"
main_ref=""
for ref in refs/remotes/origin/main refs/heads/main; do
  if git rev-parse --verify --quiet "$ref" >/dev/null; then main_ref="$ref"; break; fi
done
git bundle create -q "$stage/in/repo.bundle" HEAD ${main_ref:+"$main_ref"}
cp -R "$inputs/." "$stage/in/inputs/"
cp scripts/factory/local-agent-entry.sh "$stage/in/entry.sh"

# Paths as the container sees them: the repository at /work, the copied files under /factory/in.
prompt_file="$prompt"
if [[ -n "$prompt_override" ]]; then
  cp "$prompt_override" "$stage/in/prompt.md"
  prompt_file=/factory/in/prompt.md
fi
case "$schema" in
  @inputs/*) schema_file="/factory/in/inputs/${schema#@inputs/}" ;;
  *) schema_file="$schema" ;;
esac
input_dir="/factory/in/inputs/$inputs_sub"
input_dir="${input_dir%/.}"
issue="$(sed -n '1s/.*(#\([0-9][0-9]*\))$/\1/p' "$inputs/$inputs_sub/$issue_file")"
branch="agent/issue-${issue:-0}-local"

tag="factory-local-agent:sdk$dotnet_sdk-cli$claude_code-gitleaks$gitleaks"
echo "image $tag"
# No build context: the Dockerfile comes on stdin and copies nothing in.
MSYS_NO_PATHCONV=1 docker build --quiet --platform linux/amd64 --tag "$tag" \
  --build-arg "DOTNET_SDK=$dotnet_sdk" --build-arg "CLAUDE_CODE=$claude_code" --build-arg "GITLEAKS=$gitleaks" \
  - >/dev/null <<'DOCKERFILE' || die "image build failed"
FROM node:24-bookworm
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git libicu72 \
 && rm -rf /var/lib/apt/lists/*
ARG DOTNET_SDK
RUN curl -fsSL https://dot.net/v1/dotnet-install.sh -o /tmp/dotnet-install.sh \
 && bash /tmp/dotnet-install.sh --version "$DOTNET_SDK" --install-dir /usr/share/dotnet \
 && ln -s /usr/share/dotnet/dotnet /usr/local/bin/dotnet \
 && rm /tmp/dotnet-install.sh
ARG GITLEAKS
RUN curl -fsSL "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS}/gitleaks_${GITLEAKS}_linux_x64.tar.gz" \
  | tar -xz -C /usr/local/bin gitleaks
ARG CLAUDE_CODE
RUN npm install --prefix /opt/claude-code --ignore-scripts --no-audit --no-fund --no-save \
      "@anthropic-ai/claude-code-linux-x64@${CLAUDE_CODE}" \
 && ln -s /opt/claude-code/node_modules/@anthropic-ai/claude-code-linux-x64/claude /usr/local/bin/claude \
 && claude --version
ENV DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1 NPM_CONFIG_UPDATE_NOTIFIER=false
RUN mkdir /factory /work && chown node:node /factory /work
USER node
WORKDIR /work
DOCKERFILE

# Spec §6 item 6: the model token is the only variable passed in (by name: its value stays off the command line).
cid="$(MSYS_NO_PATHCONV=1 docker create --platform linux/amd64 -e CLAUDE_CODE_OAUTH_TOKEN "$tag" \
  bash /factory/in/entry.sh "$prompt_file" "$schema_file" "$input_dir" "$commit_required" "$branch" "$must_read")"
tar -C "$stage" -cf - in | MSYS_NO_PATHCONV=1 docker cp - "$cid:/factory"

trap - ERR
status=0
MSYS_NO_PATHCONV=1 docker start --attach "$cid" || status=$?

[[ -n "$out" ]] || out="$(mktemp -d "${TMPDIR:-/tmp}/factory-local-agent-XXXXXX")"
mkdir -p "$out"
MSYS_NO_PATHCONV=1 docker cp "$cid:/factory/out" - | tar -xf - -C "$out" --strip-components=1 \
  || echo "local-agent.sh: no results to copy out" >&2
echo "results in $out (exit $status)"
exit "$status"
