import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { parseMutationSummary, planRuns, readReport, strykerArgs, unitPairs, type MutationRun } from "./mutation.ts";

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

const ROOT = "C:\\repo";
const mutant = (line: number, status: string, endLine = line): object => ({
  id: String(line),
  mutatorName: "Equality mutation",
  replacement: "Error == null",
  location: { start: { line, column: 5 }, end: { line: endLine, column: 9 } },
  status,
});
const report = (files: Record<string, object[]>): object => ({
  schemaVersion: "2",
  files: Object.fromEntries(Object.entries(files).map(([path, mutants]) => [`${ROOT}\\${path.replaceAll("/", "\\")}`, { mutants }])),
});

describe("readReport", () => {
  const all = (files: string[] = []): MutationRun => ({ ...DOMAIN, mutate: "all", files });
  const changed = new Map<string, [number, number][]>([["src/App.Domain/Common/Results.cs", [[10, 12]]]]);

  test("after a test change, every survivor of the project is reported: the planted deleted assertion shows here", () => {
    const result = readReport(
      report({ "src/App.Domain/Common/Results.cs": [mutant(40, "Survived"), mutant(41, "Killed")], "src/App.Domain/Common/Result.cs": [mutant(7, "NoCoverage")] }),
      all(),
      ROOT,
      changed,
    );

    assert.deepEqual(result.survivors, [
      { path: "src/App.Domain/Common/Results.cs", line: 40, endLine: 40, mutator: "Equality mutation", replacement: "Error == null", status: "Survived" },
      { path: "src/App.Domain/Common/Result.cs", line: 7, endLine: 7, mutator: "Equality mutation", replacement: "Error == null", status: "NoCoverage" },
    ]);
  });

  test("for a changed source file, only survivors on its changed lines", () => {
    const result = readReport(
      report({ "src/App.Domain/Common/Results.cs": [mutant(5, "Survived"), mutant(9, "Survived", 10), mutant(20, "Survived")] }),
      { ...DOMAIN, mutate: ["Common/Results.cs"], files: ["src/App.Domain/Common/Results.cs"] },
      ROOT,
      changed,
    );

    assert.deepEqual(result.survivors.map((s) => s.line), [9]);
  });

  test("names a changed file with no mutant Stryker could test, with the statuses it got", () => {
    const result = readReport(
      report({ "src/App.Domain/Common/Results.cs": [mutant(10, "CompileError"), mutant(11, "Ignored")], "src/App.Domain/IUser.cs": [] }),
      all(["src/App.Domain/Common/Results.cs", "src/App.Domain/IUser.cs", "src/App.Domain/Gone.cs"]),
      ROOT,
      changed,
    );

    assert.deepEqual(result.notMutated, [
      { path: "src/App.Domain/Common/Results.cs", reason: "no mutant Stryker could test (1 CompileError, 1 Ignored)" },
      { path: "src/App.Domain/IUser.cs", reason: "Stryker made no mutant in it" },
      { path: "src/App.Domain/Gone.cs", reason: "not in Stryker's report" },
    ]);
  });

  test("a report that is not Stryker's JSON names every changed file of the run", () => {
    const result = readReport({ nope: true }, all(["src/App.Domain/Common/Results.cs"]), ROOT, changed);

    assert.deepEqual(result.notMutated, [{ path: "src/App.Domain/Common/Results.cs", reason: "Stryker's report could not be read" }]);
  });
});

describe("parseMutationSummary", () => {
  const summary = {
    base: "abc",
    head: "def",
    survivors: [{ path: "a.cs", line: 1, endLine: 2, mutator: "m", replacement: "r", status: "Survived" }],
    notMutated: [{ path: "b.cs", reason: "x" }],
    runs: [{ project: "src/App.Domain", outcome: "ok", detail: "1 survivor" }],
  };

  test("accepts the summary mutation-step.ts writes", () => {
    assert.deepEqual(parseMutationSummary(summary), { ok: true, summary });
  });

  test("refuses anything else, naming the first problem", () => {
    assert.deepEqual(parseMutationSummary({ ...summary, survivors: [{ path: "a.cs" }] }), {
      ok: false,
      reason: "survivor 1 is not {path, line, endLine, mutator, replacement, status}",
    });
    assert.deepEqual(parseMutationSummary([]), { ok: false, reason: "the summary is not an object" });
  });
});
