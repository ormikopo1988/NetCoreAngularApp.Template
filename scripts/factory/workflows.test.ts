// Spec §6 and §7 step 14, read off the workflow files themselves: the guards that live in YAML, not in
// decisions.ts. Line-based on purpose (no YAML parser in Node); the files keep to block style.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), "utf8").replaceAll("\r\n", "\n");

const factoryWorkflows = readdirSync(new URL(".github/workflows/", root))
  .filter((name) => name.startsWith("factory-") && name.endsWith(".yml"))
  .map((name) => `.github/workflows/${name}`);
/** Every workflow that can start an agent or write as the App. */
const gatedWorkflows = [...factoryWorkflows, ".github/workflows/claude.yml"];
const factoryFiles = [...factoryWorkflows, ".github/actions/agent-step/action.yml"];

/** The script of each `run:` key, inline or block (`|`, `>`), with the line it starts on. */
function runScripts(yaml: string): { line: number; script: string }[] {
  const lines = yaml.split("\n");
  return lines.flatMap((text, index) => {
    const match = /^(\s*)(?:- )?run:\s*(.*)$/.exec(text);
    if (match === null) {
      return [];
    }
    const [, indent = "", value = ""] = match;
    if (!/^[|>]/.test(value)) {
      return [{ line: index + 1, script: value }];
    }
    const body: string[] = [];
    for (const next of lines.slice(index + 1)) {
      if (next.trim() !== "" && next.search(/\S/) <= indent.length) {
        break;
      }
      body.push(next);
    }
    return [{ line: index + 1, script: body.join("\n") }];
  });
}

describe("factory workflows", () => {
  test("there are factory workflows to check", () => {
    assert.ok(factoryWorkflows.length >= 2, `found ${factoryWorkflows.join(", ")}`);
  });

  for (const file of [...factoryFiles, ".github/workflows/claude.yml"]) {
    test(`${file}: untrusted text reaches scripts only through env, never \${{ }} inside run: (spec §6 item 3)`, () => {
      const injected = runScripts(read(file)).filter((run) => run.script.includes("${{"));

      assert.deepEqual(
        injected.map((run) => `line ${run.line}`),
        [],
      );
    });
  }

  for (const file of gatedWorkflows) {
    test(`${file}: checks the sender against FACTORY_TRUSTED_IDS before any App token is minted (spec §6 item 1)`, () => {
      const yaml = read(file);
      const gateAt = yaml.indexOf("FACTORY_TRUSTED_IDS: ${{ vars.FACTORY_TRUSTED_IDS }}");
      const tokenAt = yaml.indexOf("actions/create-github-app-token");

      assert.ok(gateAt >= 0, "no step reads vars.FACTORY_TRUSTED_IDS");
      assert.ok(tokenAt === -1 || gateAt < tokenAt, "the App token is minted before the sender check");
    });

    test(`${file}: the steps after the sender check run only on its go (guard.ts sender exits 0 on a refusal)`, () => {
      const yaml = read(file);
      if (!yaml.includes("guard.ts sender")) {
        return; // gates inside its own script (agent-step.ts inputs fails the job on a refusal)
      }
      const afterGate = yaml.slice(yaml.indexOf("guard.ts sender"));
      const nextJobAt = afterGate.search(/^ {2}[a-z-]+:\s*$/m);
      const sameJob = nextJobAt === -1 ? afterGate : afterGate.slice(0, nextJobAt);
      const laterJobs = nextJobAt === -1 ? "" : afterGate.slice(nextJobAt);
      // Steps of the gate's own job: each needs its own if (a step later in the chain may test the claim instead).
      const ungated = sameJob
        .split(/^\s*- name: /m)
        .slice(1)
        .filter((step) => !/^\s*if: .*(outputs\.go == 'true'|steps\.claim\.outputs\.claimed == 'true')/m.test(step));

      assert.deepEqual(
        ungated.map((step) => step.split("\n")[0]),
        [],
      );
      assert.equal(
        (laterJobs.match(/^ {4}if: needs\.gate\.outputs\.go == 'true'\s*$/gm) ?? []).length,
        (laterJobs.match(/^ {2}[a-z-]+:\s*$/gm) ?? []).length,
        "every later job runs only on the gate's go",
      );
    });

    test(`${file}: every concurrency group queues, never cancels (spec §5 "No double work")`, () => {
      const yaml = read(file);
      const groups = yaml.match(/^[ \t]*concurrency:[ \t]*$/gm) ?? [];
      const queued = yaml.match(/^[ \t]*cancel-in-progress: false[ \t]*$/gm) ?? [];

      assert.equal(queued.length, groups.length, "each concurrency block says cancel-in-progress: false");
      assert.doesNotMatch(yaml, /^[ \t]*concurrency:[ \t]*\S/m, "no one-line concurrency (it cancels nothing but hides the setting)");
    });
  }

  for (const file of factoryWorkflows.filter((f) => /^\s*types: \[labeled\]/m.test(read(f)))) {
    test(`${file}: the App's own state labels never join the run's concurrency group (ignore-groups)`, () => {
      const yaml = read(file);
      const jobAt = yaml.search(/^jobs:/m);

      assert.doesNotMatch(yaml.slice(0, jobAt), /^concurrency:/m, "no workflow-level group: skipped runs would join it");
      assert.match(
        yaml.slice(jobAt),
        /^ {4}if: github\.event\.label\.name == 'agent:[a-z-]+'(?: && .*)?\s*$(?:\n {4}#.*$)*\n {4}concurrency:/m,
        "the job's concurrency sits under an if on the trigger label, so state-label runs are skipped before they queue",
      );
    });
  }

  test("factory-review.yml reviews only PRs whose head is in this repository, one run per PR (spec §5 Review)", () => {
    const yaml = read(".github/workflows/factory-review.yml");

    assert.match(yaml, /^ {2}pull_request:\n {4}types: \[labeled\]$/m);
    assert.match(
      yaml,
      /^ {4}if: github\.event\.label\.name == 'agent:review' && github\.event\.pull_request\.head\.repo\.full_name == github\.repository$/m,
    );
    assert.match(yaml, /^ {6}group: factory-review-\$\{\{ github\.event\.pull_request\.number \}\}$/m);
  });

  test("factory-implement.yml implements a labelled issue, one run at a time repository-wide (spec §5 Implement)", () => {
    const yaml = read(".github/workflows/factory-implement.yml");

    assert.match(yaml, /^ {2}issues:\n {4}types: \[labeled\]$/m);
    assert.match(yaml, /^ {4}if: github\.event\.label\.name == 'agent:implement'$/m);
    assert.match(yaml, /^ {6}group: factory-implement$/m);
  });

  for (const file of [".github/workflows/factory-review.yml", ".github/workflows/factory-implement.yml"]) {
    test(`${file}: checks the agent's commits for protected paths right before it pushes (spec §6 item 8)`, () => {
      const scripts = runScripts(read(file)).map((run) => run.script);
      const pushCommand = /\spush\s/;
      const push = scripts.find((script) => pushCommand.test(script));

      assert.ok(push !== undefined, "no step pushes the agent's commits");
      const guardAt = push.indexOf("guard.ts paths");
      assert.ok(guardAt >= 0 && guardAt < push.search(pushCommand), "guard.ts paths runs before the push, in the same step");
    });
  }

  test("factory-review.yml lets the App's bot hand its own PR to review: the gate reads FACTORY_APP_BOT_ID (spec §5 Review)", () => {
    assert.match(read(".github/workflows/factory-review.yml"), /^ {10}FACTORY_APP_BOT_ID: \$\{\{ vars\.FACTORY_APP_BOT_ID \}\}$/m);
  });

  for (const file of factoryFiles) {
    test(`${file}: every checkout drops its credentials (spec §6 item 6)`, () => {
      const steps = read(file).split(/^\s*- /m);
      const checkouts = steps.filter((step) => step.includes("uses: actions/checkout@"));

      assert.deepEqual(
        checkouts.filter((step) => !step.includes("persist-credentials: false")),
        [],
      );
    });
  }
});

describe("merge gate (ruleset code-scanning rule, #95)", () => {
  test("CodeQL runs on every pull request: no path filter, so a doc-only factory PR still gets results to merge", () => {
    const yaml = read(".github/workflows/codeql.yml");
    const trigger = /^ {2}pull_request:\n((?: {4}.*\n|\n)*)/m.exec(yaml)?.[1];

    assert.ok(trigger !== undefined, "codeql.yml has a pull_request trigger");
    assert.doesNotMatch(trigger, /paths(-ignore)?:/);
  });
});
