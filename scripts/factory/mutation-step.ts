// Mutation on the diff (docs/factory/spec.md §4, §7 step 20, #35), outside the umbrella: Stryker.NET over the C#
// changed since a base commit, through the unit-test projects. The `mutation` job of factory-review.yml runs it; so
// can a laptop (Node 24, `dotnet tool restore` first, about 1 to 5 minutes a project):
//
//   node scripts/factory/mutation-step.ts <base commit> <output folder>
//
// Writes <output folder>/mutation.json (MutationSummary, read by review-step.ts post) and one Stryker report folder
// per run; prints the survivors and the files not mutated. Exits 0 when a Stryker run fails too: the failure is in
// the summary, and the review says so. The diff is against the working tree, so uncommitted edits count; untracked
// files do not. Decisions: scripts/factory/mutation.ts.

import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { planRuns, readReport, strykerArgs, unitPairs, type MutationSummary, type NotMutated, type Survivor } from "./mutation.ts";
import { newLineRanges } from "./review.ts";

function git(...args: string[]): string {
  const result = spawnSync(process.env["GIT_BIN"] ?? "git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  }
  return result.stdout;
}

const [base, outArg] = process.argv.slice(2);
if (base === undefined || outArg === undefined) {
  console.error("usage: node scripts/factory/mutation-step.ts <base commit> <output folder>");
  process.exit(2);
}
const outDir = resolve(outArg);
mkdirSync(outDir, { recursive: true });

const root = git("rev-parse", "--show-toplevel").trim();
const head = git("rev-parse", "HEAD").trim();
const mergeBase = git("merge-base", base, "HEAD").trim();
// --no-renames: a moved file counts as added, so it is mutated like a new one.
const changed = git("diff", "--name-only", "--no-renames", "--diff-filter=d", mergeBase)
  .split("\n")
  .filter((line) => line !== "");
const changedLines = newLineRanges(git("diff", "-U0", "--no-renames", mergeBase, "--", "*.cs"));
const plan = planRuns(changed, unitPairs(readdirSync(join(root, "tests"))));

const survivors: Survivor[] = [];
const notMutated: NotMutated[] = [...plan.notMutated];
const runs: MutationSummary["runs"] = [];
for (const run of plan.runs) {
  const name = run.project.slice(run.project.lastIndexOf("/") + 1);
  const runDir = join(outDir, name);
  const files = changed.filter((path) => path.startsWith(`${run.project}/`) && path.endsWith(".cs"));
  console.log(`::group::Stryker.NET: ${run.project} (${run.mutate === "all" ? "all files: its tests changed" : run.mutate.join(", ")})`);
  const result = spawnSync("dotnet", strykerArgs(run, runDir), { cwd: join(root, run.testProject), stdio: "inherit" });
  console.log("::endgroup::");
  const reportFile = join(runDir, "reports", "mutation-report.json");
  if (result.status !== 0 || !existsSync(reportFile)) {
    const reason = `Stryker run failed (exit ${result.status ?? result.signal ?? "unknown"}); see the run log`;
    notMutated.push(...(files.length === 0 ? [run.project] : files).map((path) => ({ path, reason })));
    runs.push({ project: run.project, outcome: "failed", detail: reason });
    continue;
  }
  const read = readReport(JSON.parse(readFileSync(reportFile, "utf8")), run, root, changedLines, files);
  survivors.push(...read.survivors);
  notMutated.push(...read.notMutated);
  runs.push({ project: run.project, outcome: "ok", detail: `${read.survivors.length} survivor(s)` });
}

const summary: MutationSummary = { base: mergeBase, head, survivors, notMutated, runs };
writeFileSync(join(outDir, "mutation.json"), `${JSON.stringify(summary, null, 2)}\n`);

const lines = [
  `Mutation on the diff since ${mergeBase.slice(0, 7)}: ${runs.length} run(s), ${survivors.length} surviving mutant(s), ${notMutated.length} file(s) not mutated`,
  ...survivors.map((s) => `- survivor ${s.path}:${s.line} ${s.mutator}: ${s.replacement} (${s.status})`),
  ...notMutated.map((n) => `- not mutated ${n.path}: ${n.reason}`),
];
console.log(lines.join("\n"));
const stepSummary = process.env["GITHUB_STEP_SUMMARY"];
if (stepSummary !== undefined && stepSummary !== "") {
  appendFileSync(stepSummary, `${lines.join("\n")}\n`);
}
