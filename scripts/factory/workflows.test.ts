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

    test(`${file}: every concurrency group queues, never cancels (spec §5 "No double work")`, () => {
      const yaml = read(file);
      const groups = yaml.match(/^[ \t]*concurrency:[ \t]*$/gm) ?? [];
      const queued = yaml.match(/^[ \t]*cancel-in-progress: false[ \t]*$/gm) ?? [];

      assert.equal(queued.length, groups.length, "each concurrency block says cancel-in-progress: false");
      assert.doesNotMatch(yaml, /^[ \t]*concurrency:[ \t]*\S/m, "no one-line concurrency (it cancels nothing but hides the setting)");
    });
  }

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
