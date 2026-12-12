// Spec §6 and §7 step 14, read off the workflow files themselves: the guards that live in YAML, not in
// decisions.ts. Line-based on purpose (no YAML parser in Node); the files keep to block style.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { scheduledWorkflows } from "./sweep.ts";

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

/** The jobs of a workflow by id, each with its text (block style, two-space job keys under `jobs:`). */
function jobsOf(yaml: string): { id: string; text: string }[] {
  const body = yaml.slice(yaml.search(/^jobs:/m));
  const starts = [...body.matchAll(/^ {2}([a-z-]+):\s*$/gm)];
  return starts.map((match, i) => ({
    id: match[1] ?? "",
    text: body.slice(match.index, starts[i + 1]?.index ?? body.length),
  }));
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

  for (const file of factoryFiles) {
    test(`${file}: no one-line run: holds ": " or " #" unquoted, which YAML misreads (it broke factory-explore.yml, #37)`, () => {
      const misread = read(file)
        .split("\n")
        .map((text, index) => ({ line: index + 1, value: /^\s*(?:- )?run:[ \t]+(.*)$/.exec(text)?.[1] ?? "" }))
        .filter(({ value }) => value !== "" && !/^["'|>]/.test(value) && (value.includes(": ") || value.includes(" #")));

      assert.deepEqual(
        misread.map(({ line, value }) => `line ${line}: ${value}`),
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
      // A later job runs on the gate's go, or on the claim made after it (always(): the release runs after a failure).
      assert.equal(
        (
          laterJobs.match(/^ {4}if: (?:always\(\) && )?needs\.(?:gate\.outputs\.go|claim\.outputs\.claimed) == 'true'\s*$/gm) ?? []
        ).length,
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

      assert.doesNotMatch(yaml.slice(jobAt), /^ +concurrency:/m, "one group for the whole run, at workflow level (#88: three jobs)");
      assert.match(
        yaml.slice(0, jobAt),
        /^concurrency:\n {2}group: \$\{\{ github\.event\.label\.name == 'agent:[a-z-]+'(?: && [^|']+)? && (?:format\('factory-[a-z-]+-\{0\}', [a-z_.]+\)|'factory-[a-z-]+') \|\| format\('factory-skipped-\{0\}', github\.run_id\) \}\}$/m,
        "any other label gets a group of its own run, so state-label runs never queue behind or replace a real one",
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
    assert.match(
      yaml,
      /^ {2}group: \$\{\{ github\.event\.label\.name == 'agent:review' && github\.event\.pull_request\.head\.repo\.full_name == github\.repository && format\('factory-review-\{0\}', github\.event\.pull_request\.number\) \|\| format\('factory-skipped-\{0\}', github\.run_id\) \}\}$/m,
    );
  });

  test("factory-implement.yml implements a labelled issue, one run at a time repository-wide (spec §5 Implement)", () => {
    const yaml = read(".github/workflows/factory-implement.yml");

    assert.match(yaml, /^ {2}issues:\n {4}types: \[labeled\]$/m);
    assert.match(yaml, /^ {4}if: github\.event\.label\.name == 'agent:implement'$/m);
    assert.match(
      yaml,
      /^ {2}group: \$\{\{ github\.event\.label\.name == 'agent:implement' && 'factory-implement' \|\| format\('factory-skipped-\{0\}', github\.run_id\) \}\}$/m,
    );
  });

  test("factory-explore.yml explores labelled issues in one batch, one run at a time repository-wide (spec §5 Explore)", () => {
    const yaml = read(".github/workflows/factory-explore.yml");

    assert.match(yaml, /^ {2}issues:\n {4}types: \[labeled\]$/m);
    assert.match(yaml, /^ {4}if: github\.event\.label\.name == 'agent:explore'$/m);
    assert.match(
      yaml,
      /^ {2}group: \$\{\{ github\.event\.label\.name == 'agent:explore' && 'factory-explore' \|\| format\('factory-skipped-\{0\}', github\.run_id\) \}\}$/m,
    );
  });

  test("factory-explore.yml changes no code: the agent may leave no commit, and nothing is pushed (spec §5 Explore)", () => {
    const yaml = read(".github/workflows/factory-explore.yml");

    assert.match(yaml, /^ {10}commit-required: 'false'$/m);
    assert.deepEqual(
      runScripts(yaml).filter((run) => /\spush\s|git bundle/.test(run.script)).map((run) => `line ${run.line}`),
      [],
    );
    assert.doesNotMatch(yaml, /permission-contents: write|permission-pull-requests: write/, "its App token writes issues only");
  });

  test("factory-decompose.yml splits a labelled spec, one run at a time repository-wide (spec §5 Decompose and queue)", () => {
    const yaml = read(".github/workflows/factory-decompose.yml");

    assert.match(yaml, /^ {2}issues:\n {4}types: \[labeled\]$/m);
    assert.match(yaml, /^ {4}if: github\.event\.label\.name == 'agent:implement-spec'$/m);
    assert.match(
      yaml,
      /^ {2}group: \$\{\{ github\.event\.label\.name == 'agent:implement-spec' && 'factory-decompose' \|\| format\('factory-skipped-\{0\}', github\.run_id\) \}\}$/m,
    );
  });

  test("factory-decompose.yml changes no code: no commit needed, nothing pushed, its token files issues and dispatches the queue", () => {
    const yaml = read(".github/workflows/factory-decompose.yml");

    assert.match(yaml, /^ {10}commit-required: 'false'$/m);
    assert.deepEqual(
      runScripts(yaml).filter((run) => /\spush\s|git bundle/.test(run.script)).map((run) => `line ${run.line}`),
      [],
    );
    assert.doesNotMatch(yaml, /permission-contents: write|permission-pull-requests: write/);
    assert.match(yaml, /gh workflow run factory-queue\.yml /);
  });

  test("factory-queue.yml starts on a closed spec child, a person's re-queue or re-label, dispatch, and a block-style safety-net cron the sweep watches (spec §5, §6 item 11)", () => {
    const yaml = read(".github/workflows/factory-queue.yml");
    const children = "contains(join(github.event.issue.labels.*.name, ' '), 'spec:')";
    // A person's label only: the App's own labels (agent:queued on the children it files) never start or queue a run.
    const relevant =
      "github.event_name != 'issues' || " +
      `(github.event.action == 'closed' && ${children}) || ` +
      "(github.event.action == 'labeled' && github.event.sender.type != 'Bot' && " +
      `(github.event.label.name == 'agent:implement-spec' || (github.event.label.name == 'agent:queued' && ${children})))`;

    assert.match(yaml, /^on:\n {2}schedule:\n {4}- cron: '41 5,17 \* \* \*'\n {2}issues:\n {4}types: \[closed, labeled\]\n {2}workflow_dispatch:$/m);
    // Twice a day: a daily cron could exceed the sweep's 24 h silence alarm on a late run.
    assert.ok(yaml.includes(`    if: ${relevant}\n`), "claim runs only for a relevant issues event");
    assert.ok(
      yaml.includes(`  group: \${{ (${relevant}) && 'factory-queue' || format('factory-skipped-{0}', github.run_id) }}\n  cancel-in-progress: false`),
      "any other issues event gets a group of its own run",
    );
    const files = factoryWorkflows.map((path) => ({ path, text: read(path) }));
    assert.ok(scheduledWorkflows(files, ".github/workflows/factory-sweep.yml").includes(".github/workflows/factory-queue.yml"));
  });

  test("factory-queue.yml lets the App's bot dispatch it (its gate reads FACTORY_APP_BOT_ID)", () => {
    const yaml = read(".github/workflows/factory-queue.yml");

    assert.match(yaml.slice(0, yaml.indexOf("guard.ts sender")), /^ {10}FACTORY_APP_BOT_ID: \$\{\{ vars\.FACTORY_APP_BOT_ID \}\}$/m);
  });

  for (const file of [".github/workflows/factory-queue.yml", ".github/workflows/factory-implement.yml"]) {
    test(`${file}: job next dispatches the queue when a run that claimed ends, its token actions write only (#39, #140)`, () => {
      const next = jobsOf(read(file)).find((job) => job.id === "next")?.text ?? "";

      assert.match(next, /^ {4}needs: \[claim, publish\]\n {4}if: always\(\) && needs\.claim\.outputs\.claimed == 'true'$/m);
      assert.match(next, /^ {4}permissions: \{\}$/m);
      assert.match(next, /gh workflow run factory-queue\.yml /);
      assert.deepEqual(next.match(/permission-.*/g), ["permission-actions: write"]);
    });
  }

  test("factory-queue.yml builds as implement does: same prompt and schema, the child from the claim job (spec §6 item 7)", () => {
    const yaml = read(".github/workflows/factory-queue.yml");

    assert.match(yaml, /^ {10}prompt-file: scripts\/factory\/prompts\/implement\.md$/m);
    assert.match(yaml, /^ {10}schema-file: scripts\/factory\/schemas\/implement\.schema\.json$/m);
    assert.match(yaml, /^ {6}ISSUE_NUMBER: \$\{\{ needs\.claim\.outputs\.issue \}\}$/m);
    assert.match(yaml, /^ {10}RETRY_LABEL: agent:queued$/m, "a failed child is retried through the queue");
    assert.doesNotMatch(yaml, /commit-required/);
  });

  for (const file of [
    ".github/workflows/factory-review.yml",
    ".github/workflows/factory-implement.yml",
    ".github/workflows/factory-explore.yml",
    ".github/workflows/factory-decompose.yml",
    ".github/workflows/factory-queue.yml",
    ".github/workflows/factory-retro.yml",
  ]) {
    test(`${file}: no App token is minted in, or handed to, the job where the agent runs (spec §6 item 6, #88)`, () => {
      const yaml = read(file);
      const agentJobs = jobsOf(yaml).filter((job) => job.text.includes("uses: ./.github/actions/agent-step"));

      assert.equal(agentJobs.length, 1, "one job runs the agent");
      for (const job of agentJobs) {
        assert.doesNotMatch(job.text, /create-github-app-token|app-token|GH_TOKEN|GITHUB_TOKEN|github\.token/, `job ${job.id}`);
      }
      assert.doesNotMatch(yaml, /needs\.[a-z-]+\.outputs\.[a-z-]*token/, "no job passes a token on in its outputs");
    });

    test(`${file}: the token job after the agent runs scripts from its own checkout, not the agent's tree (#88)`, () => {
      const jobs = jobsOf(read(file));
      const agentJob = jobs.find((job) => job.text.includes("uses: ./.github/actions/agent-step"));
      const after = jobs.filter((job) => agentJob !== undefined && new RegExp(`^ {4}needs: .*\\b${agentJob.id}\\b`, "m").test(job.text));

      assert.equal(after.length, 1, "one job follows the agent job");
      const job = after[0]?.text ?? "";
      assert.match(job, /uses: actions\/create-github-app-token@/, "it holds the App token");
      // The fallback is a SHA from the event, for a claim job that failed before it read start-sha: the release
      // still needs scripts to run, and the event's default ref (a PR's merge ref) may not exist.
      const checkoutAt = job.search(
        /uses: actions\/checkout@[^\n]*\n {8}with:\n {10}ref: \$\{\{ needs\.claim\.outputs\.start-sha \|\| github\.(?:sha|event\.pull_request\.head\.sha) \}\}\n/,
      );
      assert.ok(checkoutAt >= 0, "it checks out the commit the agent started from (needs.claim.outputs.start-sha), else the event's SHA");
      assert.ok(checkoutAt < job.indexOf("node scripts/factory/"), "the checkout comes before any factory script");
      for (const path of job.match(/^ {10}path: .*$/gm) ?? []) {
        assert.match(path, /path: \$\{\{ runner\.temp \}\}\//, "artifacts land outside the work tree");
      }
      const moves = runScripts(job).filter((run) => /git\S* +(?:-c +\S+ +)*(?:checkout|switch|reset|merge|pull|am|apply|cherry-pick|rebase|restore|worktree)\b/.test(run.script));
      assert.deepEqual(moves.map((run) => run.script), [], "the agent's commits never reach the work tree");
      // Explore pushes nothing, so has no bundle to verify.
      if (runScripts(job).some((run) => /\spush\s/.test(run.script))) {
        const verifyAt = job.indexOf("guard.ts bundle");
        assert.ok(verifyAt >= 0 && verifyAt < job.indexOf("guard.ts paths"), "the bundle is verified before the path guard and the push");
      }
    });
  }

  for (const file of [".github/workflows/factory-review.yml", ".github/workflows/factory-implement.yml", ".github/workflows/factory-queue.yml", ".github/workflows/factory-retro.yml"]) {
    test(`${file}: checks the agent's commits for protected paths right before it pushes (spec §6 item 8)`, () => {
      const scripts = runScripts(read(file)).map((run) => run.script);
      const pushCommand = /\spush\s/;
      const push = scripts.find((script) => pushCommand.test(script));

      assert.ok(push !== undefined, "no step pushes the agent's commits");
      const guardAt = push.indexOf("guard.ts paths");
      assert.ok(guardAt >= 0 && guardAt < push.search(pushCommand), "guard.ts paths runs before the push, in the same step");
    });
  }

  test("factory-review.yml runs mutation on the diff with no token and no secret, beside the agent (spec §4, #35)", () => {
    const mutation = jobsOf(read(".github/workflows/factory-review.yml")).find((job) => job.id === "mutation");

    assert.ok(mutation !== undefined, "no mutation job");
    assert.match(mutation.text, /^ {4}needs: claim$/m);
    assert.doesNotMatch(mutation.text, /secrets\.|create-github-app-token|GH_TOKEN/);
    assert.match(mutation.text, /node scripts\/factory\/mutation-step\.ts "\$BASE_SHA"/);
  });

  test("factory-review.yml lets the App's bot hand its own PR to review: the gate reads FACTORY_APP_BOT_ID (spec §5 Review)", () => {
    assert.match(read(".github/workflows/factory-review.yml"), /^ {10}FACTORY_APP_BOT_ID: \$\{\{ vars\.FACTORY_APP_BOT_ID \}\}$/m);
  });

  test(".github/actions/agent-step/action.yml restores caches but never saves one from the agent's machine (#88)", () => {
    const yaml = read(".github/actions/agent-step/action.yml");

    assert.doesNotMatch(yaml, /uses: actions\/cache@|uses: actions\/cache\/save@/, "no cache save (actions/cache saves in its post step)");
    assert.doesNotMatch(yaml, /^ {8}cache: /m, "no setup-* cache input (it saves in its post step)");
    assert.match(yaml, /^ {8}package-manager-cache: false$/m, "setup-node's automatic cache is off");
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
