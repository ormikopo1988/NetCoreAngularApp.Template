#!/usr/bin/env bash
# Secret scan: gitleaks over the change.
#
#   scripts/check-secrets.sh          scan the change (below)
#   scripts/check-secrets.sh --all    scan the full history of every branch instead of the commits
#
# The change: the commits since the merge base with main (origin/main when present; the full
# history of HEAD when on main or no main exists), plus staged and unstaged changes to tracked
# files. Untracked files are not scanned; stage them first.
# Runs `gitleaks` from PATH (v8.19 or later: `git --staged`), else the pinned image through Docker.
# Accepted findings are listed by fingerprint in .gitleaksignore. Findings are redacted.
# Exit: 0 no leaks, 1 leaks found or gitleaks could not run, 2 bad usage.

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1

# Pinned: a new gitleaks release can change rules or flags. Bump on purpose (docs/tech-stack.md too).
IMAGE="zricethezav/gitleaks:v8.30.1"

ALL=0
for arg in "$@"; do
  case "$arg" in
    --all) ALL=1 ;;
    -h | --help) sed -n '2,/^[^#]/p' "${BASH_SOURCE[0]}" | sed -n 's/^# \{0,1\}//p'; exit 0 ;;
    *) echo "check-secrets.sh: unknown argument '$arg'" >&2; exit 2 ;;
  esac
done

# gitleaks ARGS... with the repository as the source; .gitleaksignore is read from the working directory.
if command -v gitleaks >/dev/null 2>&1; then
  run_gitleaks() { gitleaks "$@" "$ROOT"; }
elif docker info >/dev/null 2>&1; then
  # Git Bash: give Docker a Windows path and stop MSYS rewriting /repo.
  host_root="$ROOT"
  command -v cygpath >/dev/null 2>&1 && host_root="$(cygpath -m "$ROOT")"
  # core.safecrlf=false: the container's git warns on every CRLF file of a Windows checkout,
  # and gitleaks reports any git stderr as an error.
  run_gitleaks() {
    MSYS_NO_PATHCONV=1 docker run --rm -v "$host_root:/repo" -w /repo \
      -e GIT_CONFIG_COUNT=1 -e GIT_CONFIG_KEY_0=core.safecrlf -e GIT_CONFIG_VALUE_0=false \
      "$IMAGE" "$@" /repo
  }
else
  echo "gitleaks is not installed and Docker is not running"
  exit 1
fi

COMMON=(--redact --no-banner --no-color --verbose --log-level warn)

base=""
if [ "$ALL" = 0 ]; then
  for main in origin/main main; do
    if git rev-parse --verify --quiet "$main^{commit}" >/dev/null; then
      base="$(git merge-base HEAD "$main" 2>/dev/null)" && break
    fi
  done
fi
head="$(git rev-parse HEAD)" || exit 1

if [ "$ALL" = 1 ]; then
  echo "== commits: full history, all branches"
  log_opts="--all"
elif [ -z "$base" ] || [ "$base" = "$head" ]; then
  echo "== commits: full history of HEAD"
  log_opts="$head"
else
  echo "== commits: ${base:0:7}..${head:0:7}"
  log_opts="$base..$head"
fi

rc=0
run_gitleaks git "${COMMON[@]}" --log-opts="$log_opts" || rc=1
echo "== staged changes"
run_gitleaks git "${COMMON[@]}" --staged || rc=1
echo "== unstaged changes"
run_gitleaks git "${COMMON[@]}" --pre-commit || rc=1

exit "$rc"
