#!/usr/bin/env bash
# File-size check: a file over 5000 tokens (bytes / 4) fails.
#
#   scripts/check-file-size.sh             check every tracked file and untracked, not-ignored file
#   scripts/check-file-size.sh FILE...     check only these files (the pre-commit hook passes staged files)
#
# Exempt: lock files, EF designer and model snapshot files, the generated App Insights
# dashboard template, and the factory documents (docs/factory/*.md).
# Exit: 0 no file over the limit, 1 at least one over. Paths are relative to the repository root.

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1

MAX_TOKENS=5000

exempt() {
  case "$1" in
    package-lock.json | */package-lock.json | packages.lock.json | */packages.lock.json) return 0 ;;
    *.Designer.cs | *ModelSnapshot.cs) return 0 ;;
    infra/core/monitor/applicationinsights-dashboard.bicep) return 0 ;;
    docs/factory/*.md) return 0 ;;
  esac
  return 1
}

files=()
if [ "$#" -gt 0 ]; then
  files=("$@")
else
  while IFS= read -r -d '' file; do
    files+=("$file")
  done < <(git ls-files -z --cached --others --exclude-standard)
fi

measured=()
for file in "${files[@]}"; do
  # Deleted in the working tree, or not a regular file: nothing to measure.
  [ -f "$file" ] || continue
  exempt "$file" && continue
  measured+=("$file")
done
[ "${#measured[@]}" -eq 0 ] && exit 0

# One stat call per batch, not one process per file (process start-up is slow in Git Bash).
failed=0
while IFS=' ' read -r bytes file; do
  tokens=$((bytes / 4))
  if [ "$tokens" -gt "$MAX_TOKENS" ]; then
    echo "$file: ~$tokens tokens (bytes/4), limit $MAX_TOKENS. Split by feature into smaller files."
    failed=1
  fi
done < <(printf '%s\0' "${measured[@]}" | xargs -0 stat -c '%s %n' --)

exit "$failed"
