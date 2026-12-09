// Mutation on the diff (docs/factory/spec.md §4, §7 step 20, #35): which Stryker.NET runs a PR needs, and what its
// reports say. Pure functions, no I/O; scripts/factory/mutation-step.ts runs Stryker, review-step.ts posts the result.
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

export interface Survivor {
  path: string;
  line: number;
  endLine: number;
  mutator: string;
  replacement: string;
  /** Survived: tests ran and none failed. NoCoverage: no test ran it. */
  status: "Survived" | "NoCoverage";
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
 * mutant may have lost the assertion that killed it (the planted case: a deleted assertion). Changed source files
 * of a project with no unit-test project are named, not mutated.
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

/** Stryker statuses of a mutant the tests ran against (or could have: NoCoverage). */
const TESTED = new Set(["Killed", "Survived", "Timeout", "NoCoverage"]);

interface ReportMutant {
  mutatorName?: unknown;
  replacement?: unknown;
  status?: unknown;
  location?: { start?: { line?: unknown }; end?: { line?: unknown } };
}

const slashes = (path: string): string => path.replaceAll("\\", "/");

/**
 * One run's Stryker JSON report (mutation-testing-elements schema): its survivors and which of `run.files` it could
 * not mutate. `root` is the repository folder the report's absolute paths start with; `changedLines` the new-file
 * line ranges of the diff (-U0).
 */
export function readReport(
  report: unknown,
  run: MutationRun,
  root: string,
  changedLines: ReadonlyMap<string, readonly (readonly [number, number])[]>,
): { survivors: Survivor[]; notMutated: NotMutated[] } {
  const changedFiles = run.files;
  const files = (report as { files?: unknown } | null)?.files;
  if (typeof files !== "object" || files === null) {
    return { survivors: [], notMutated: changedFiles.map((path) => ({ path, reason: "Stryker's report could not be read" })) };
  }
  const prefix = `${slashes(root).replace(/\/$/, "")}/`;
  const byPath = new Map(
    Object.entries(files as Record<string, { mutants?: unknown }>).map(([path, file]) => [
      slashes(path).startsWith(prefix) ? slashes(path).slice(prefix.length) : slashes(path),
      (Array.isArray(file.mutants) ? file.mutants : []) as ReportMutant[],
    ]),
  );
  const onChangedLine = (path: string, first: number, last: number): boolean =>
    run.mutate === "all" || (changedLines.get(path) ?? []).some(([from, to]) => first <= to && last >= from);

  const survivors = [...byPath].flatMap(([path, mutants]) =>
    mutants.flatMap((m): Survivor[] => {
      const line = Number(m.location?.start?.line);
      const endLine = Number(m.location?.end?.line ?? line);
      if ((m.status !== "Survived" && m.status !== "NoCoverage") || !Number.isInteger(line) || !onChangedLine(path, line, endLine)) {
        return [];
      }
      return [{ path, line, endLine, mutator: String(m.mutatorName ?? ""), replacement: String(m.replacement ?? ""), status: m.status }];
    }),
  );
  const notMutated = changedFiles.flatMap((path): NotMutated[] => {
    const mutants = byPath.get(path);
    if (mutants === undefined) {
      return [{ path, reason: "not in Stryker's report" }];
    }
    if (mutants.length === 0) {
      return [{ path, reason: "Stryker made no mutant in it" }];
    }
    if (mutants.some((m) => TESTED.has(String(m.status)))) {
      return [];
    }
    const counts = new Map<string, number>();
    mutants.forEach((m) => counts.set(String(m.status), (counts.get(String(m.status)) ?? 0) + 1));
    return [{ path, reason: `no mutant Stryker could test (${[...counts].map(([status, n]) => `${n} ${status}`).join(", ")})` }];
  });
  return { survivors, notMutated };
}

/** What the review's publish job has: the mutation job's summary, or why there is none. */
export type MutationResult = { summary: MutationSummary } | { missing: string };

/** Body lines per list: the verdict stays under GitHub's 65536 characters. */
const MAX_LISTED = 50;
/** Inline comments per review: the rest stay in the body. */
const MAX_INLINE = 30;
const MAX_REPLACEMENT = 200;

const short = (sha: string): string => sha.slice(0, 7);
const clip = (text: string): string => (text.length > MAX_REPLACEMENT ? `${text.slice(0, MAX_REPLACEMENT)}…` : text);
const capped = (items: string[]): string[] =>
  items.length > MAX_LISTED ? [...items.slice(0, MAX_LISTED), `- … and ${items.length - MAX_LISTED} more (the run's mutation-report artifact has all)`] : items;

/**
 * The review's Mutation section and its inline comments (spec §4: survivors posted by review as comments). A
 * survivor is inline only on a line of a hunk of the commit the review is on, which is the mutated one unless fix
 * commits came after it.
 */
export function mutationSection(
  result: MutationResult,
  reviewedSha: string,
  inHunk: (path: string, line: number) => boolean,
): { lines: string[]; comments: { path: string; line: number; body: string }[] } {
  if ("missing" in result) {
    return { lines: ["### Mutation", "", `No result: ${result.missing}.`, ""], comments: [] };
  }
  const { summary } = result;
  const sameCode = summary.head === reviewedSha;
  const inline = (s: Survivor): boolean => sameCode && inHunk(s.path, s.line);
  const why = (s: Survivor): string => (s.status === "Survived" ? "the tests ran and none failed" : "no test runs this code");
  const runs = summary.runs.map((r) => `${r.project} ${r.outcome} (${r.detail})`).join("; ");
  return {
    lines: [
      "### Mutation",
      "",
      `Stryker.NET on the diff since \`${short(summary.base)}\`, at \`${short(summary.head)}\`: ${summary.survivors.length} surviving mutant(s), ${summary.notMutated.length} file(s) not mutated. Runs: ${runs === "" ? "none (no C# change a unit-test project covers)" : runs}.`,
      ...(sameCode ? [] : ["", `The fix commits came after this run: line numbers are those of \`${short(summary.head)}\`.`]),
      ...(summary.survivors.length === 0
        ? []
        : [
            "",
            "Surviving mutants:",
            "",
            ...capped(
              summary.survivors.map(
                (s) => `- \`${s.path}:${s.line}\`${inline(s) ? " (inline)" : ""}: ${s.mutator}, \`${clip(s.replacement)}\`; ${why(s)}`,
              ),
            ),
          ]),
      ...(summary.notMutated.length === 0
        ? []
        : ["", "Files not mutated:", "", ...capped(summary.notMutated.map((n) => `- \`${n.path}\`: ${n.reason}`))]),
      "",
    ],
    comments: summary.survivors.filter(inline).slice(0, MAX_INLINE).map((s) => ({
      path: s.path,
      line: s.line,
      body: `**Mutation**: surviving mutant (${s.mutator}): \`${clip(s.replacement)}\`. ${
        s.status === "Survived" ? "The tests ran and none failed: an assertion is missing or too weak." : "No test runs this code."
      }`,
    })),
  };
}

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
    hasOnly(s, ["path", "line", "endLine", "mutator", "replacement", "status"]) &&
    isShortText(s["path"]) &&
    Number.isInteger(s["line"]) &&
    Number.isInteger(s["endLine"]) &&
    isShortText(s["mutator"]) &&
    isShortText(s["replacement"]) &&
    (s["status"] === "Survived" || s["status"] === "NoCoverage");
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
    [bad(survivors, isSurvivor) >= 0, `survivor ${bad(survivors, isSurvivor) + 1} is not {path, line, endLine, mutator, replacement, status}`],
    [bad(notMutated, isNotMutated) >= 0, `not-mutated file ${bad(notMutated, isNotMutated) + 1} is not {path, reason}`],
    [bad(runs, isRun) >= 0, `run ${bad(runs, isRun) + 1} is not {project, outcome, detail}`],
  ];
  const failed = checks.find(([isBad]) => isBad);
  return failed === undefined ? { ok: true, summary: value as unknown as MutationSummary } : { ok: false, reason: failed[1] };
}
