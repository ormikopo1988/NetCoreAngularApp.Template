// Mutation on the diff (docs/factory/spec.md §4, §7 step 20, #35): which Stryker.NET runs a PR needs, and what its
// reports say. Pure functions, no I/O; scripts/factory/mutation-step.ts runs Stryker; review.ts renders the result.
//
// Stryker's own `--since` is not used: its libgit2 diff counted 128 untouched files as changed on a Windows clone,
// and any changed non-C# file makes it test every mutant. The diff comes from git here, and Stryker gets `--mutate`.

/** A source project and the unit-test project that mutates it. Repository-relative folders, / separated. */
export interface UnitPair {
  project: string;
  testProject: string;
}

/** One Stryker run: from `testProject`, on `project`; "all" when the tests changed, else the changed files. */
export interface MutationRun extends UnitPair {
  /** Paths relative to `project`. */
  mutate: "all" | string[];
  /** The changed source files of `project` (repository paths, generated files left out): named when not mutated. */
  files: string[];
}

export interface NotMutated {
  path: string;
  reason: string;
}

/** A mutant the tests ran against and none failed. */
export interface Survivor {
  path: string;
  line: number;
  endLine: number;
  mutator: string;
  replacement: string;
}

/** What mutation-step.ts writes and the review's publish job reads. */
export interface MutationSummary {
  /** The merge base the diff was taken from, and the commit mutated. */
  base: string;
  head: string;
  survivors: Survivor[];
  notMutated: NotMutated[];
  runs: { project: string; outcome: "ok" | "failed"; detail: string }[];
}

const UNIT_SUFFIX = ".Tests.Unit";
const NO_UNIT_TESTS = "no unit-test project (tests/<project>.Tests.Unit) to mutate it with";

/** The unit-test folders under tests/ (names only), each paired with src/<name without .Tests.Unit>. */
export function unitPairs(testFolders: readonly string[]): UnitPair[] {
  return testFolders
    .filter((name) => name.endsWith(UNIT_SUFFIX))
    .map((name) => ({ project: `src/${name.slice(0, -UNIT_SUFFIX.length)}`, testProject: `tests/${name}` }));
}

/** Generated C# (designer files, EF model snapshots): never written by hand, never judged. */
const isGenerated = (path: string): boolean => /\.Designer\.cs$|ModelSnapshot\.cs$/.test(path);

const under = (folder: string, path: string): boolean => path.startsWith(`${folder}/`);

/**
 * The runs for the changed C# files (`git diff --name-only`, deleted files left out). A changed source file is
 * mutated through its project's unit tests, alone; a changed unit-test file mutates its whole project, since any
 * mutant its tests cover may have lost the assertion that killed it (readReport keeps only those). Changed source
 * files of a project with no unit-test project are named, not mutated.
 */
export function planRuns(changedFiles: readonly string[], pairs: readonly UnitPair[]): { runs: MutationRun[]; notMutated: NotMutated[] } {
  const files = changedFiles.filter((path) => path.endsWith(".cs") && !isGenerated(path));
  const runs = pairs.flatMap((pair): MutationRun[] => {
    const sources = files.filter((path) => under(pair.project, path));
    if (files.some((path) => under(pair.testProject, path))) {
      return [{ ...pair, mutate: "all", files: sources }];
    }
    return sources.length === 0 ? [] : [{ ...pair, mutate: sources.map((path) => path.slice(pair.project.length + 1)), files: sources }];
  });
  const notMutated = files
    .filter((path) => under("src", path) && !pairs.some((pair) => under(pair.project, path)))
    .map((path) => ({ path, reason: NO_UNIT_TESTS }));
  return { runs, notMutated };
}

/** The project's name: the folder's last segment (its .csproj and its report folder carry it). */
export const projectName = (project: string): string => project.slice(project.lastIndexOf("/") + 1);
const projectFile = (project: string): string => `${projectName(project)}.csproj`;

/**
 * `dotnet` arguments for one run, started in the test project's folder; the pinned tool from .config/dotnet-tools.json.
 * `--test-runner mtp`: xUnit v3 tests are Microsoft Testing Platform apps; under the default VSTest runner Stryker's
 * coverage capture failed and every mutant survived (score 0 % on Domain, 100 % under MTP; seen 2026-12-09).
 */
export function strykerArgs(run: MutationRun, outputDir: string): string[] {
  const mutate = run.mutate === "all" ? [] : run.mutate.flatMap((path) => ["--mutate", `**/${path}`]);
  return [
    "tool", "run", "dotnet-stryker", "--project", projectFile(run.project), "--test-runner", "mtp",
    "--reporter", "json", "--output", outputDir, ...mutate,
  ];
}

/** Line ranges per path, new-file numbering. */
export type LineRanges = ReadonlyMap<string, readonly (readonly [number, number])[]>;

/**
 * The lines a `git diff -U0` touches, per new path: each hunk's new lines, and for a hunk that only deletes, the two
 * lines around the deletion (`+c,0` means after line c), so a deleted assertion still marks the test it was in.
 */
export function touchedLines(diff: string): Map<string, [number, number][]> {
  const ranges = new Map<string, [number, number][]>();
  let path: string | undefined;
  for (const line of diff.split(/\r?\n/)) {
    if (line.startsWith("+++ ")) {
      path = line.startsWith("+++ b/") ? line.slice("+++ b/".length) : undefined;
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk !== null && path !== undefined) {
      const first = Number(hunk[1]);
      const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
      ranges.set(path, [...(ranges.get(path) ?? []), count > 0 ? [first, first + count - 1] : [first, first + 1]]);
    }
  }
  return ranges;
}

/** Statuses of a mutant the tests ran against; and of one that could not be tested though it should have been. */
const TESTED = new Set(["Killed", "Survived", "Timeout", "NoCoverage"]);
const UNTESTABLE = new Set(["CompileError", "RuntimeError"]);

interface Span {
  start?: { line?: unknown };
  end?: { line?: unknown };
}

interface ReportMutant {
  mutatorName?: unknown;
  replacement?: unknown;
  status?: unknown;
  coveredBy?: unknown;
  location?: Span;
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const slashes = (path: string): string => path.replaceAll("\\", "/");
const lines = (span: Span | undefined): [number, number] | undefined => {
  const first = Number(span?.start?.line);
  const last = Number(span?.end?.line ?? first);
  return Number.isInteger(first) && Number.isInteger(last) ? [first, last] : undefined;
};
const overlaps = (ranges: LineRanges, path: string, span: [number, number] | undefined): boolean =>
  span !== undefined && (ranges.get(path) ?? []).some(([from, to]) => span[0] <= to && span[1] >= from);
const counted = (mutants: readonly ReportMutant[]): string => {
  const counts = new Map<string, number>();
  mutants.forEach((m) => counts.set(String(m.status), (counts.get(String(m.status)) ?? 0) + 1));
  return [...counts].map(([status, n]) => `${n} ${status}`).join(", ");
};

/**
 * One run's Stryker JSON report (mutation-testing-elements schema): its survivors and which of `run.files` it could
 * not mutate. `root` is the repository folder the report's absolute paths start with; `touched` the diff's lines
 * (touchedLines). A survivor counts when it sits on a touched line of a changed source file, or when a test that
 * covers it (`coveredBy`) has a touched line: the planted case, a deleted assertion. A survivor with no coverage data
 * counts after any test change, since nothing says which tests cover it.
 */
export function readReport(report: unknown, run: MutationRun, root: string, touched: LineRanges): { survivors: Survivor[]; notMutated: NotMutated[] } {
  const parsed = report as { files?: unknown; testFiles?: unknown } | null;
  if (typeof parsed?.files !== "object" || parsed.files === null) {
    return { survivors: [], notMutated: run.files.map((path) => ({ path, reason: "Stryker's report could not be read" })) };
  }
  const prefix = `${slashes(root).replace(/\/$/, "")}/`;
  const relative = (path: string): string => (slashes(path).startsWith(prefix) ? slashes(path).slice(prefix.length) : slashes(path));
  const byPath = new Map(
    Object.entries(parsed.files as Record<string, { mutants?: unknown }>).map(([path, file]) => [
      relative(path),
      (Array.isArray(file.mutants) ? file.mutants : []) as ReportMutant[],
    ]),
  );
  const testFiles = (typeof parsed.testFiles === "object" && parsed.testFiles !== null ? parsed.testFiles : {}) as Record<string, { tests?: unknown }>;
  const changedTests = new Set(
    Object.entries(testFiles).flatMap(([path, file]) =>
      ((Array.isArray(file.tests) ? file.tests : []) as { id?: unknown; location?: Span }[])
        .filter((test) => overlaps(touched, relative(path), lines(test.location)))
        .map((test) => String(test.id)),
    ),
  );
  const testsChanged = run.mutate === "all";
  const counts = (m: ReportMutant): boolean =>
    Array.isArray(m.coveredBy) ? m.coveredBy.some((id) => changedTests.has(String(id))) : true;

  const survivors = [...byPath].flatMap(([path, mutants]) =>
    mutants.flatMap((m): Survivor[] => {
      const span = lines(m.location);
      if (m.status !== "Survived" || span === undefined || !(overlaps(touched, path, span) || (testsChanged && counts(m)))) {
        return [];
      }
      return [{ path, line: span[0], endLine: span[1], mutator: text(m.mutatorName), replacement: text(m.replacement) }];
    }),
  );
  const notMutated = run.files.flatMap((path): NotMutated[] => {
    const mutants = byPath.get(path);
    if (mutants === undefined) {
      return [{ path, reason: "not in Stryker's report" }];
    }
    if (mutants.length === 0) {
      return [{ path, reason: "Stryker made no mutant in it" }];
    }
    const onTouched = mutants.filter((m) => overlaps(touched, path, lines(m.location)));
    const tested = onTouched.filter((m) => TESTED.has(String(m.status)));
    const untestable = onTouched.filter((m) => UNTESTABLE.has(String(m.status)));
    if (onTouched.length > 0 && tested.length === 0) {
      return [{ path, reason: `no mutant on its changed lines could be tested (${counted(onTouched)})` }];
    }
    if (untestable.length > 0) {
      return [{ path, reason: `${untestable.length} of ${onTouched.length} mutants on its changed lines could not be tested (${counted(untestable)})` }];
    }
    return [];
  });
  return { survivors, notMutated };
}

/** What the review's publish job has: the mutation job's summary, or why there is none. */
export type MutationResult = { summary: MutationSummary } | { missing: string };

export type ParsedSummary = { ok: true; summary: MutationSummary } | { ok: false; reason: string };

const MAX_ITEMS = 5000;
const isShortText = (value: unknown): value is string => typeof value === "string" && value.length <= 1000;
const hasOnly = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) && Object.keys(value).every((key) => keys.includes(key));

/** The publish job reads the mutation job's file as data: shape and size checked before anything is posted from it. */
export function parseMutationSummary(value: unknown): ParsedSummary {
  if (!hasOnly(value, ["base", "head", "survivors", "notMutated", "runs"])) {
    return { ok: false, reason: "the summary is not an object" };
  }
  const list = (key: string): unknown[] | undefined => {
    const items = value[key];
    return Array.isArray(items) && items.length <= MAX_ITEMS ? items : undefined;
  };
  const isSurvivor = (s: unknown): boolean =>
    hasOnly(s, ["path", "line", "endLine", "mutator", "replacement"]) &&
    isShortText(s["path"]) &&
    Number.isInteger(s["line"]) &&
    Number.isInteger(s["endLine"]) &&
    isShortText(s["mutator"]) &&
    isShortText(s["replacement"]);
  const isNotMutated = (n: unknown): boolean => hasOnly(n, ["path", "reason"]) && isShortText(n["path"]) && isShortText(n["reason"]);
  const isRun = (r: unknown): boolean =>
    hasOnly(r, ["project", "outcome", "detail"]) && isShortText(r["project"]) && (r["outcome"] === "ok" || r["outcome"] === "failed") && isShortText(r["detail"]);
  const bad = (items: unknown[] | undefined, valid: (item: unknown) => boolean): number => items?.findIndex((item) => !valid(item)) ?? -1;
  const survivors = list("survivors");
  const notMutated = list("notMutated");
  const runs = list("runs");
  const checks: [failed: boolean, reason: string][] = [
    [!isShortText(value["base"]) || !isShortText(value["head"]), "base and head are not commit names"],
    [survivors === undefined || notMutated === undefined || runs === undefined, `survivors, notMutated and runs are not lists of at most ${MAX_ITEMS}`],
    [bad(survivors, isSurvivor) >= 0, `survivor ${bad(survivors, isSurvivor) + 1} is not {path, line, endLine, mutator, replacement}`],
    [bad(notMutated, isNotMutated) >= 0, `not-mutated file ${bad(notMutated, isNotMutated) + 1} is not {path, reason}`],
    [bad(runs, isRun) >= 0, `run ${bad(runs, isRun) + 1} is not {project, outcome, detail}`],
  ];
  const failed = checks.find(([isBad]) => isBad);
  return failed === undefined ? { ok: true, summary: value as unknown as MutationSummary } : { ok: false, reason: failed[1] };
}
