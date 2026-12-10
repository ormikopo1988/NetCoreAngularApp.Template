import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { parseMutationSummary, planRuns, readReport, strykerArgs, touchedLines, unitPairs, type MutationRun } from "./mutation.ts";

const DOMAIN = { project: "src/App.Domain", testProject: "tests/App.Domain.Tests.Unit" };
const APPLICATION = { project: "src/App.Application", testProject: "tests/App.Application.Tests.Unit" };
const PAIRS = [DOMAIN, APPLICATION];

describe("unitPairs", () => {
  test("pairs each tests/<Name>.Tests.Unit folder with src/<Name>; other test folders mutate nothing", () => {
    assert.deepEqual(unitPairs(["App.Domain.Tests.Unit", "App.Application.Tests.Integration", "App.Architecture.Tests"]), [
      DOMAIN,
    ]);
  });
});

describe("planRuns", () => {
  test("a changed source file is mutated through its project's unit tests, only that file", () => {
    const plan = planRuns(["src/App.Domain/Common/Results.cs"], PAIRS);

    assert.deepEqual(plan.runs, [{ ...DOMAIN, mutate: ["Common/Results.cs"], files: ["src/App.Domain/Common/Results.cs"] }]);
    assert.deepEqual(plan.notMutated, []);
  });

  test("a changed test file mutates its whole project: any mutant may lose the assertion that killed it", () => {
    const plan = planRuns(["tests/App.Domain.Tests.Unit/Common/ResultsTests.cs", "src/App.Domain/Common/Results.cs"], PAIRS);

    assert.deepEqual(plan.runs, [{ ...DOMAIN, mutate: "all", files: ["src/App.Domain/Common/Results.cs"] }]);
  });

  test("names a changed source file no unit-test project mutates, and runs nothing for an untouched project", () => {
    const plan = planRuns(["src/App.Persistence/ApplicationDbContext.cs"], PAIRS);

    assert.deepEqual(plan.runs, []);
    assert.deepEqual(plan.notMutated, [
      { path: "src/App.Persistence/ApplicationDbContext.cs", reason: "no unit-test project (tests/<project>.Tests.Unit) to mutate it with" },
    ]);
  });

  test("a test change with a new migration's generated files names none of them", () => {
    const plan = planRuns(["tests/App.Domain.Tests.Unit/ATests.cs", "src/App.Domain/X.Designer.cs", "src/App.Domain/AppModelSnapshot.cs"], PAIRS);

    assert.deepEqual(plan.runs, [{ ...DOMAIN, mutate: "all", files: [] }]);
  });

  test("leaves out generated files and files outside src/ and the unit-test folders", () => {
    const plan = planRuns(
      ["src/App.Domain/Foo.Designer.cs", "src/App.Migrations/Migrations/AppDbContextModelSnapshot.cs", "tests/App.Architecture.Tests/LayerTests.cs"],
      PAIRS,
    );

    assert.deepEqual(plan, { runs: [], notMutated: [] });
  });
});

describe("strykerArgs", () => {
  test("runs Stryker from the test project on its source project, JSON report into the output folder", () => {
    assert.deepEqual(strykerArgs({ ...DOMAIN, mutate: "all", files: [] }, "/out/App.Domain"), [
      "tool", "run", "dotnet-stryker", "--project", "App.Domain.csproj", "--test-runner", "mtp", "--reporter", "json", "--output", "/out/App.Domain",
    ]);
  });

  test("limits the mutation to the changed files", () => {
    assert.deepEqual(strykerArgs({ ...DOMAIN, mutate: ["Common/Results.cs", "Entities/Foo.cs"], files: [] }, "/o").slice(11), [
      "--mutate", "**/Common/Results.cs", "--mutate", "**/Entities/Foo.cs",
    ]);
  });
});

describe("touchedLines", () => {
  test("takes each hunk's new lines, and for a deletion the lines on both sides of it", () => {
    const diff = [
      "+++ b/tests/T.cs",
      "@@ -309 +308,0 @@ public class ResultsTests",
      "-        result.EventId.Should().Be(overrideEventId);",
      "+++ b/src/A.cs",
      "@@ -10,0 +11,2 @@",
      "+a",
      "+b",
      "@@ -20 +22 @@",
      "-c",
      "+d",
    ].join("\n");

    assert.deepEqual(
      touchedLines(diff),
      new Map([
        ["tests/T.cs", [[308, 309]]],
        ["src/A.cs", [[11, 12], [22, 22]]],
      ]),
    );
  });
});

const ROOT = "C:\\repo";
const mutant = (line: number, status: string, coveredBy?: string[], endLine = line): object => ({
  id: String(line),
  mutatorName: "Equality mutation",
  replacement: "Error == null",
  location: { start: { line, column: 5 }, end: { line: endLine, column: 9 } },
  status,
  ...(coveredBy === undefined ? {} : { coveredBy }),
});
const win = (path: string): string => `${ROOT}\\${path.replaceAll("/", "\\")}`;
const report = (files: Record<string, object[]>, tests: Record<string, { id: string; from: number; to: number }[]> = {}): object => ({
  schemaVersion: "2",
  files: Object.fromEntries(Object.entries(files).map(([path, mutants]) => [win(path), { mutants }])),
  testFiles: Object.fromEntries(
    Object.entries(tests).map(([path, list]) => [
      win(path),
      { tests: list.map((t) => ({ id: t.id, name: t.id, location: { start: { line: t.from }, end: { line: t.to } } })) },
    ]),
  ),
});
const survivor = (path: string, line: number): object => ({ path, line, endLine: line, mutator: "Equality mutation", replacement: "Error == null" });

describe("readReport", () => {
  const all = (files: string[] = []): MutationRun => ({ ...DOMAIN, mutate: "all", files });
  const TESTS = "tests/App.Domain.Tests.Unit/Common/ResultsTests.cs";
  const RESULTS = "src/App.Domain/Common/Results.cs";

  test("after a test change, a survivor counts when a test with a touched line covers it: the planted deleted assertion", () => {
    const result = readReport(
      report(
        { [RESULTS]: [mutant(152, "Survived", ["override"]), mutant(40, "Survived", ["other"]), mutant(41, "Killed", ["override"])] },
        { [TESTS]: [{ id: "override", from: 297, to: 310 }, { id: "other", from: 12, to: 22 }] },
      ),
      all(),
      ROOT,
      new Map([[TESTS, [[308, 309]]]]),
    );

    assert.deepEqual(result.survivors, [survivor(RESULTS, 152)]);
  });

  test("a survivor with no coverage data counts after a test change: nothing says which tests cover it", () => {
    const result = readReport(report({ [RESULTS]: [mutant(7, "Survived")] }), all(), ROOT, new Map([[TESTS, [[1, 1]]]]));

    assert.deepEqual(result.survivors, [survivor(RESULTS, 7)]);
  });

  test("for a changed source file, survivors on its touched lines only; NoCoverage is not a survivor", () => {
    const result = readReport(
      report({ [RESULTS]: [mutant(5, "Survived"), mutant(9, "Survived", [], 10), mutant(20, "Survived"), mutant(11, "NoCoverage")] }),
      { ...DOMAIN, mutate: ["Common/Results.cs"], files: [RESULTS] },
      ROOT,
      new Map([[RESULTS, [[10, 12]]]]),
    );

    assert.deepEqual(result.survivors.map((s) => s.line), [9]);
  });

  test("names a changed file Stryker could not mutate, or mutate fully, on its touched lines", () => {
    const touched = new Map<string, [number, number][]>([
      [RESULTS, [[10, 12]]],
      ["src/App.Domain/Partial.cs", [[1, 9]]],
      ["src/App.Domain/Comment.cs", [[50, 50]]],
    ]);
    const result = readReport(
      report({
        [RESULTS]: [mutant(10, "CompileError"), mutant(11, "Ignored"), mutant(30, "Killed")],
        "src/App.Domain/Partial.cs": [mutant(2, "Killed"), mutant(3, "CompileError"), mutant(4, "Survived")],
        "src/App.Domain/Comment.cs": [mutant(2, "Killed")],
        "src/App.Domain/IUser.cs": [],
      }),
      all([RESULTS, "src/App.Domain/Partial.cs", "src/App.Domain/Comment.cs", "src/App.Domain/IUser.cs", "src/App.Domain/Gone.cs"]),
      ROOT,
      touched,
    );

    assert.deepEqual(result.notMutated, [
      { path: RESULTS, reason: "no mutant on its changed lines could be tested (1 CompileError, 1 Ignored)" },
      { path: "src/App.Domain/Partial.cs", reason: "1 of 3 mutants on its changed lines could not be tested (1 CompileError)" },
      { path: "src/App.Domain/IUser.cs", reason: "Stryker made no mutant in it" },
      { path: "src/App.Domain/Gone.cs", reason: "not in Stryker's report" },
    ]);
  });

  test("a report that is not Stryker's JSON names every changed file of the run", () => {
    const result = readReport({ nope: true }, all([RESULTS]), ROOT, new Map());

    assert.deepEqual(result.notMutated, [{ path: RESULTS, reason: "Stryker's report could not be read" }]);
  });
});

describe("parseMutationSummary", () => {
  const summary = {
    base: "abc",
    head: "def",
    survivors: [{ path: "a.cs", line: 1, endLine: 2, mutator: "m", replacement: "r" }],
    notMutated: [{ path: "b.cs", reason: "x" }],
    runs: [{ project: "src/App.Domain", outcome: "ok", detail: "1 survivor" }],
  };

  test("accepts the summary mutation-step.ts writes", () => {
    assert.deepEqual(parseMutationSummary(summary), { ok: true, summary });
  });

  test("refuses anything else, naming the first problem", () => {
    assert.deepEqual(parseMutationSummary({ ...summary, survivors: [{ path: "a.cs" }] }), {
      ok: false,
      reason: "survivor 1 is not {path, line, endLine, mutator, replacement}",
    });
    assert.deepEqual(parseMutationSummary([]), { ok: false, reason: "the summary is not an object" });
  });
});
