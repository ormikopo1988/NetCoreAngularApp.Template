#!/usr/bin/env bash
# Skills pin check: every file under .claude/skills/ matches its SHA-256 in .claude/skills/SHA256SUMS.
#
#   scripts/check-skills.sh          check
#   scripts/check-skills.sh --pin    rewrite SHA256SUMS from the files as they are (a human, after reading the change)
#
# SHA256SUMS lines: "<sha256>  <path from the repository root>", sorted by path. The hash is taken with
# carriage returns removed, so a CRLF checkout (core.autocrlf) hashes the same as the LF blob.
# Reads tracked files and untracked, not-ignored files, so a new skill file counts before its first commit.
# Fails on a file with no pin, a file whose hash differs from its pin, and a pin whose file is gone.
# Exit: 0 every file matches, 1 at least one does not, 2 bad usage.

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1

DIR=.claude/skills
SUMS="$DIR/SHA256SUMS"

case "$#:${1:-}" in
  0:) mode=check ;;
  1:--pin) mode=pin ;;
  *) echo "usage: scripts/check-skills.sh [--pin]" >&2; exit 2 ;;
esac

files=()
while IFS= read -r -d '' file; do
  [ -f "$file" ] && [ "$file" != "$SUMS" ] && files+=("$file")
done < <(git ls-files -z --cached --others --exclude-standard -- "$DIR")

# hash_of FILE: SHA-256 of the file with carriage returns removed.
hash_of() { tr -d '\r' < "$1" | sha256sum | cut -d' ' -f1; }

if [ "$mode" = pin ]; then
  for file in "${files[@]}"; do
    echo "$(hash_of "$file")  $file"
  done | LC_ALL=C sort -k2 > "$SUMS"
  echo "pinned ${#files[@]} files in $SUMS"
  exit 0
fi

declare -A pins=()
if [ -f "$SUMS" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    [ -z "$line" ] && continue
    pins["${line#*  }"]="${line%%  *}"
  done < "$SUMS"
fi

failed=0
for file in "${files[@]}"; do
  actual="$(hash_of "$file")"
  if [ -z "${pins[$file]+set}" ]; then
    failed=1
    echo "$file is not pinned in $SUMS (new $actual)"
  elif [ "${pins[$file]}" != "$actual" ]; then
    failed=1
    echo "$file does not match its pin in $SUMS (pinned ${pins[$file]}, now $actual)"
  fi
  unset 'pins[$file]'
done
while IFS= read -r file; do
  [ -z "$file" ] && continue
  failed=1
  echo "$file is pinned in $SUMS but missing"
done < <(printf '%s\n' "${!pins[@]}" | LC_ALL=C sort)

exit "$failed"
