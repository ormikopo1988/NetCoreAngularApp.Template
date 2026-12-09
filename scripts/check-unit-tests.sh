#!/usr/bin/env bash
# Every-unit-has-tests check: each unit of the Application and Domain layers has a matching test.
#
#   scripts/check-unit-tests.sh
#
# Units and the tests that match them (paths under src/ and tests/, project prefix NetCoreAngularApp.Template.):
#   Application/<Feature>/        a *Tests.cs file under Application.Tests.Unit/<Feature>/
#                                 or Application.Tests.Integration/<Feature>/
#   Domain/Entities/<Entity>.cs   Domain.Tests.Unit/Entities/<Entity>Tests.cs,
#   Domain/Entities/<Entity>/     or a *Tests.cs file under Domain.Tests.Unit/Entities/<Entity>/
#
# Reads tracked files and untracked, not-ignored files, so a new folder counts before its first commit.
# A failure prints a first test to start from. Exit: 0 every unit has tests, 1 at least one has none.

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1

PREFIX=NetCoreAngularApp.Template
APP="src/$PREFIX.Application"
ENTITIES="src/$PREFIX.Domain/Entities"
APP_UNIT_TESTS="tests/$PREFIX.Application.Tests.Unit"
APP_INT_TESTS="tests/$PREFIX.Application.Tests.Integration"
DOMAIN_TESTS="tests/$PREFIX.Domain.Tests.Unit"

files=()
while IFS= read -r -d '' file; do
  [ -f "$file" ] && files+=("$file")
done < <(git ls-files -z --cached --others --exclude-standard -- "$APP" "$ENTITIES" tests)

# has_test PATH_PREFIX...: some *Tests.cs file starts with one of the prefixes.
has_test() {
  local file prefix
  for file in "${files[@]}"; do
    [[ "$file" == *Tests.cs ]] || continue
    for prefix in "$@"; do
      [[ "$file" == "$prefix"* ]] && return 0
    done
  done
  return 1
}

# example_source DIR: the .cs file a first test should cover; prefers a service, skips interfaces.
example_source() {
  local dir="$1" file candidates=()
  for file in "${files[@]}"; do
    [[ "$file" == "$dir/"*.cs ]] && candidates+=("$file")
  done
  for file in "${candidates[@]}"; do
    [[ "$file" == */Services/*.cs ]] && { echo "$file"; return; }
  done
  for file in "${candidates[@]}"; do
    [[ "$(basename "$file")" =~ ^I[A-Z] ]] || { echo "$file"; return; }
  done
  [ "${#candidates[@]}" -gt 0 ] && echo "${candidates[0]}"
}

# first_test SOURCE_FILE SOURCE_ROOT TEST_PROJECT: prints the test file path and a skeleton.
first_test() {
  local source="$1" source_root="$2" project="$3" relative class folder namespace path
  relative="${source#"$source_root"/}"
  class="$(basename "$relative" .cs)Tests"
  folder="$(dirname "$relative")"
  namespace="$(basename "$project")"
  path="$project/$class.cs"
  if [ "$folder" != "." ]; then
    namespace="$namespace.${folder//\//.}"
    path="$project/$folder/$class.cs"
  fi
  echo "  first test: $path"
  cat <<EOF
    namespace $namespace;

    public class $class
    {
        [Fact] // rename to Method_ShouldExpected_WhenCondition for the behaviour under test
        public void Method_ShouldExpected_WhenCondition()
        {
            // Arrange

            // Act

            // Assert
        }
    }
EOF
}

failed=0

# Application features: each folder directly under the project, except build output.
declare -A features=()
for file in "${files[@]}"; do
  [[ "$file" == "$APP/"*/* ]] || continue
  feature="${file#"$APP"/}"
  feature="${feature%%/*}"
  case "$feature" in bin | obj | Properties) continue ;; esac
  features["$feature"]=1
done
for feature in $(printf '%s\n' "${!features[@]}" | sort); do
  has_test "$APP_UNIT_TESTS/$feature/" "$APP_INT_TESTS/$feature/" && continue
  failed=1
  echo "$APP/$feature/ has no tests: add a *Tests.cs file under $APP_UNIT_TESTS/$feature/ (or $APP_INT_TESTS/$feature/)."
  source="$(example_source "$APP/$feature")"
  [ -n "$source" ] && first_test "$source" "$APP" "$APP_UNIT_TESTS"
  echo
done

# Domain entities: each .cs file or folder directly under Domain/Entities.
declare -A entities=()
for file in "${files[@]}"; do
  [[ "$file" == "$ENTITIES/"* ]] || continue
  entity="${file#"$ENTITIES"/}"
  case "$entity" in
    */*) entities["${entity%%/*}"]=dir ;;
    *.cs) entities["${entity%.cs}"]=file ;;
  esac
done
for entity in $(printf '%s\n' "${!entities[@]}" | sort); do
  has_test "$DOMAIN_TESTS/Entities/${entity}Tests.cs" "$DOMAIN_TESTS/Entities/$entity/" && continue
  failed=1
  echo "$ENTITIES/$entity has no tests: add $DOMAIN_TESTS/Entities/${entity}Tests.cs (or a *Tests.cs file under $DOMAIN_TESTS/Entities/$entity/)."
  if [ "${entities[$entity]}" = file ]; then
    first_test "$ENTITIES/$entity.cs" "src/$PREFIX.Domain" "$DOMAIN_TESTS"
  else
    source="$(example_source "$ENTITIES/$entity")"
    [ -n "$source" ] && first_test "$source" "src/$PREFIX.Domain" "$DOMAIN_TESTS"
  fi
  echo
done

exit "$failed"
