#!/usr/bin/env bash
# Umbrella check: runs every repository check, prints only failures, each with a fix line.
#
#   scripts/check.sh               run every check, in order, ending with `clean`
#   scripts/check.sh format eslint run only the named checks (in the order given)
#   scripts/check.sh --quick       skip test-int, ngtest and ngbuild (named ids always run)
#   scripts/check.sh --list        print the check ids, one per line
#
# Exit: 0 all selected checks passed, 1 at least one failed, 2 bad usage.
# Runs past failures. Full logs go to a temporary folder outside the repository.
# Works on Linux and in Git Bash on Windows.

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SLN="./NetCoreAngularApp.Template.sln"
CLIENT="src/NetCoreAngularApp.Template.Client"
UNIT_TESTS=(
  tests/NetCoreAngularApp.Template.Domain.Tests.Unit
  tests/NetCoreAngularApp.Template.Application.Tests.Unit
  tests/NetCoreAngularApp.Template.Api.Tests.Unit
)
INT_TESTS=tests/NetCoreAngularApp.Template.Application.Tests.Integration
ARCH_TESTS=tests/NetCoreAngularApp.Template.Architecture.Tests
MIGRATIONS=src/NetCoreAngularApp.Template.Migrations
API=src/NetCoreAngularApp.Template.Api

ALL_IDS=(restore build test-unit test-int format allow-scripts prettier eslint ngtest ngbuild filesize unit-tests skills arch ef-pending secrets factory clean)
QUICK_SKIP=" test-int ngtest ngbuild "

usage() {
  # The header comment, from line 2 to the first line that is not a comment.
  sed -n '2,/^[^#]/p' "${BASH_SOURCE[0]}" | sed -n 's/^# \{0,1\}//p'
}

# Set when restore / build pass in this run, so later steps can skip repeating them.
RESTORED=0
BUILT=0
# Set when build fails in this run, so the test checks report that instead of rebuilding.
BUILD_FAILED=0

restore_flag() { [[ "$RESTORED" = 1 ]] && printf -- '--no-restore'; }
# Without a build in this run, dotnet test builds; GITHUB_ACTIONS=true on every dotnet
# build or test keeps the DotnetFormatOnBuild target (Directory.Build.targets) from rewriting files.
build_flags() {
  restore_flag
  [[ "$BUILT" = 1 ]] && printf -- ' --no-build'
}
build_ok() {
  if [[ "$BUILD_FAILED" = 1 ]]; then
    echo "skipped: build failed"
    return 1
  fi
}

need_node_modules() {
  if [[ ! -d "$CLIENT/node_modules" ]]; then
    echo "$CLIENT/node_modules is missing"
    return 1
  fi
}

# --- checks: each prints its output to stdout/stderr and returns non-zero on failure ---

check_restore() {
  dotnet restore "$SLN" && RESTORED=1
}

check_build() {
  # shellcheck disable=SC2046
  if GITHUB_ACTIONS=true dotnet build "$SLN" -c Release $(restore_flag); then
    BUILT=1
  else
    BUILD_FAILED=1
    return 1
  fi
}

check_test-unit() {
  local rc=0 project
  build_ok || return 1
  for project in "${UNIT_TESTS[@]}"; do
    # shellcheck disable=SC2046
    GITHUB_ACTIONS=true dotnet test "$project" -c Release $(build_flags) || rc=1
  done
  return "$rc"
}

check_test-int() {
  build_ok || return 1
  # shellcheck disable=SC2046
  GITHUB_ACTIONS=true dotnet test "$INT_TESTS" -c Release $(build_flags)
}

check_format() {
  # shellcheck disable=SC2046
  dotnet format "$SLN" --verify-no-changes $(restore_flag)
}

# npm install scripts: every installed package that has one must be on package.json's
# lavamoat.allowScripts list (true = allowed, false = denied). On a failure, list says which.
check_allow-scripts() {
  need_node_modules || return 1
  (cd "$CLIENT" && npx --no-install allow-scripts check) && return 0
  (cd "$CLIENT" && npx --no-install allow-scripts list)
  return 1
}

check_prettier() { need_node_modules && (cd "$CLIENT" && npm run format:check); }
check_eslint() { need_node_modules && (cd "$CLIENT" && npm run lint); }
check_ngtest() { need_node_modules && (cd "$CLIENT" && npm run test:ci); }
check_ngbuild() {
  need_node_modules && mkdir -p src/NetCoreAngularApp.Template.Api/wwwroot && (cd "$CLIENT" && npm run build)
}

check_filesize() { scripts/check-file-size.sh; }
check_secrets() { scripts/check-secrets.sh; }
check_unit-tests() { scripts/check-unit-tests.sh; }
check_skills() { scripts/check-skills.sh; }

# Architecture rules (docs/standards.md#layer-direction, #errors-travel-as-results), read from the compiled assemblies.
check_arch() {
  build_ok || return 1
  # shellcheck disable=SC2046
  GITHUB_ACTIONS=true dotnet test "$ARCH_TESTS" -c Release $(build_flags)
}

# dotnet-ef comes from the tool manifest (.config/dotnet-tools.json), never a global install,
# so its version matches the EF Core runtime. Release like the other checks; reuses this run's build.
check_ef-pending() {
  build_ok || return 1
  dotnet tool restore || return 1
  local no_build=()
  [[ "$BUILT" = 1 ]] && no_build=(--no-build)
  GITHUB_ACTIONS=true dotnet tool run dotnet-ef migrations has-pending-model-changes \
    -p "$MIGRATIONS" -s "$API" --configuration Release "${no_build[@]}"
}

# Factory decision seam (scripts/factory): type check with the client's TypeScript, then Node's test runner.
check_factory() {
  need_node_modules && "$CLIENT/node_modules/.bin/tsc" -p scripts/factory && node --test "scripts/factory/*.test.ts"
}

check_clean() {
  local status
  status="$(git status --porcelain)" || return 1
  if [[ -n "$status" ]]; then
    echo "Working tree is not clean:"
    echo "$status"
    return 1
  fi
}

# --- fix lines: one per check, printed after its failure ---

NPM_CI="cd $CLIENT && npm ci --ignore-scripts --no-audit --no-fund && npx --no-install allow-scripts run  (needs npm 11; under npm 10: npx -y npm@11 ci ...)"

fix_line() {
  local id="$1" log="$2"
  if grep -q 'node_modules is missing' "$log" 2>/dev/null; then
    echo "run: $NPM_CI"
    return
  fi
  if grep -q '^skipped: build failed' "$log" 2>/dev/null; then
    echo "fix the build first, then run: scripts/check.sh build $id"
    return
  fi
  case "$id" in
    restore) echo "run: dotnet restore $SLN  (NU1901-NU1904: bump the package in Directory.Packages.props past the advisory; do not suppress the audit)" ;;
    build) echo "fix the errors above in the code (no #pragma or NoWarn), then run: scripts/check.sh build" ;;
    test-unit) echo "fix the failing tests, then run: scripts/check.sh test-unit" ;;
    test-int) echo "start Docker if it is not running; fix the failing tests, then run: scripts/check.sh test-int" ;;
    format) echo "run: dotnet format $SLN" ;;
    allow-scripts) echo "a package under 'unconfigured packages' above runs an install script: run cd $CLIENT && npx allow-scripts auto, which lists it as false (denied); set it to true only if the app needs that script (pin its #version), then run: scripts/check.sh allow-scripts" ;;
    prettier) echo "run: cd $CLIENT && npm run format" ;;
    eslint) echo "fix the lint errors above (try: cd $CLIENT && npx eslint . --fix), then run: scripts/check.sh eslint" ;;
    ngtest) echo "fix the failing tests (no Chrome? install it or set CHROME_BIN), then run: scripts/check.sh ngtest" ;;
    ngbuild) echo "fix the build errors above, then run: scripts/check.sh ngbuild" ;;
    filesize) echo "split each file above by feature, then run: scripts/check.sh filesize" ;;
    unit-tests) echo "add the first test shown above for each unit (docs/standards.md#every-unit-has-tests), then run: scripts/check.sh unit-tests" ;;
    skills) echo "a file under .claude/skills/ differs from its pin: undo the change, or (a human, after reading the diff) run scripts/check-skills.sh --pin and commit .claude/skills/SHA256SUMS; then run: scripts/check.sh skills" ;;
    arch) echo "fix each type above per the docs/standards.md anchor named in the failure message, then run: scripts/check.sh arch" ;;
    ef-pending)
      if grep -q -i -E 'Cannot find a (manifest file|tool in the manifest)|dotnet tool restore' "$log" 2>/dev/null; then
        echo "run: dotnet tool restore  (needs .config/dotnet-tools.json pinning dotnet-ef at the EF Core runtime version), then run: scripts/check.sh ef-pending"
      elif grep -q '^Build failed' "$log" 2>/dev/null; then
        echo "fix the build first (see: scripts/check.sh build), then run: scripts/check.sh ef-pending"
      else
        echo "add a migration for the model change: dotnet tool run dotnet-ef migrations add <Name> -p $MIGRATIONS -s $API; then run: scripts/check.sh ef-pending"
      fi
      ;;
    secrets)
      if grep -q 'gitleaks is not installed' "$log" 2>/dev/null; then
        echo "install gitleaks (https://github.com/gitleaks/gitleaks) or start Docker, then run: scripts/check.sh secrets"
      else
        echo "remove each secret above (rotate it if real; a committed one must leave the branch history, not just the tree); a false positive goes in .gitleaksignore by its Fingerprint, which a human must add. Then run: scripts/check.sh secrets"
      fi
      ;;
    factory) echo "fix the type errors or failing tests above (decisions live in scripts/factory/decisions.ts), then run: scripts/check.sh factory" ;;
    clean) echo "commit your own changes before checking; if a build or test wrote the file, delete it and add it to .gitignore or make it write to a temp folder (package-lock.json rewritten? run: git checkout -- $CLIENT/package-lock.json)" ;;
    *) echo "rerun: scripts/check.sh $id" ;;
  esac
}

# Lines worth showing from a failed check's log; falls back to its tail.
excerpt() {
  local log="$1" lines=""
  if [[ "$(wc -l <"$log")" -le 20 ]]; then
    lines="$(cat "$log")"
  else
    # Error-looking lines, first occurrence only, in log order.
    lines="$(grep -E ': error |^error|[[:space:]]error[[:space:]]|ERROR|[Ff]ailed|FAIL|\[warn\]|✗|✖|×' "$log" |
      grep -v -E -i '^[[:space:]]*0 error|build succeeded|passed!|failed: +0,' |
      awk '!seen[$0]++' | head -n 20)"
  fi
  if [[ -z "$lines" ]]; then
    lines="$(tail -n 20 "$log")"
  fi
  printf '%s\n' "$lines" | sed 's/^/    /'
}

# --- arguments ---

QUICK=0
NAMED=0
SELECTED=()
for arg in "$@"; do
  case "$arg" in
    --list) printf '%s\n' "${ALL_IDS[@]}"; exit 0 ;;
    --quick) QUICK=1 ;;
    -h|--help) usage; exit 0 ;;
    -*) echo "check.sh: unknown option '$arg'" >&2; usage >&2; exit 2 ;;
    *)
      if [[ " ${ALL_IDS[*]} " != *" $arg "* ]]; then
        echo "check.sh: unknown check id '$arg' (see scripts/check.sh --list)" >&2
        exit 2
      fi
      SELECTED+=("$arg")
      NAMED=1
      ;;
  esac
done
[[ "${#SELECTED[@]}" -eq 0 ]] && SELECTED=("${ALL_IDS[@]}")

cd "$ROOT" || exit 2
LOG_DIR="$(mktemp -d "${TMPDIR:-/tmp}/check.XXXXXX")" || exit 2

# --- run ---

passed=0
failed=()
for id in "${SELECTED[@]}"; do
  # --quick trims the full list only; ids named on the command line always run.
  if [[ "$QUICK" = 1 ]] && [[ "$NAMED" = 0 ]] && [[ "$QUICK_SKIP" == *" $id "* ]]; then
    continue
  fi
  log="$LOG_DIR/$id.log"
  start=$SECONDS
  # Run in this shell (not a subshell) so RESTORED/BUILT survive; output goes to the log only.
  "check_$id" >"$log" 2>&1 </dev/null
  rc=$?
  cd "$ROOT" || exit 2
  if [[ "$rc" -eq 0 ]]; then
    passed=$((passed + 1))
  else
    failed+=("$id")
    echo "FAIL $id ($((SECONDS - start)) s)"
    excerpt "$log"
    echo "  log: $log"
    echo "  $(fix_line "$id" "$log")"
    echo
  fi
done

if [[ "${#failed[@]}" -eq 0 ]]; then
  echo "check.sh: $passed passed"
  rm -rf "$LOG_DIR"
  exit 0
fi
echo "check.sh: $passed passed, ${#failed[@]} failed (${failed[*]})"
exit 1
