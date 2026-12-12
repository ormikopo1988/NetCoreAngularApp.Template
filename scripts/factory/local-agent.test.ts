// Spec §7 step 19 (#33): the local loop (local-agent.sh) runs the agent step as the runner does. Read off the
// script and the workflow files, line-based like workflows.test.ts: each task's prompt, schema, input folder
// and commit rule match the workflow's agent step, and the container gets the model token and nothing else.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), "utf8").replaceAll("\r\n", "\n");
const script = read("scripts/factory/local-agent.sh");

/** The task table: `  <task>) key=value ... ;;` lines in the script's `case "$task"`. */
function tasks(): Map<string, Record<string, string>> {
  const arms = [...script.matchAll(/^ {2}([a-z]+)\) ((?:[a-z_]+=\S+ )+);;$/gm)];
  return new Map(
    arms.map((arm) => [
      arm[1] ?? "",
      Object.fromEntries(
        (arm[2] ?? "")
          .trim()
          .split(" ")
          .map((pair) => pair.split("=") as [string, string]),
      ),
    ]),
  );
}

/** A `key: value` of the workflow's agent step (`uses: ./.github/actions/agent-step`), quotes dropped. */
function agentStepInput(workflow: string, key: string): string | undefined {
  const step = workflow.slice(workflow.indexOf("uses: ./.github/actions/agent-step"));
  const block = step.slice(0, step.search(/\n {6}- /) === -1 ? step.length : step.search(/\n {6}- /));
  const match = new RegExp(`^\\s+${key}:\\s*(.*)$`, "m").exec(block)?.[1];
  return match?.trim().replaceAll(/^'|'$/g, "");
}

/** The paths of the `agent-inputs` artifact upload, if the workflow has one. */
function uploadedInputs(workflow: string): string[] {
  const start = workflow.search(/^\s+name: agent-inputs$/m);
  if (start === -1 || !workflow.slice(0, start).trimEnd().endsWith("with:")) {
    return [];
  }
  const path = /path: \|?\n?((?:\s+\S.*\n)+?)\s+retention-days/.exec(workflow.slice(start))?.[1] ?? "";
  return path
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

const RUNNER_TEMP = "${{ runner.temp }}/";

describe("local-agent.sh", () => {
  test("has the decompose, explore, implement, retro, review and test tasks", () => {
    assert.deepEqual([...tasks().keys()].sort(), ["decompose", "explore", "implement", "retro", "review", "test"]);
  });

  for (const [name, task] of tasks()) {
    const workflow = read(`.github/workflows/${task["workflow"] ?? "missing"}`);

    test(`${name}: same prompt as ${task["workflow"]}`, () => {
      assert.equal(task["prompt"], agentStepInput(workflow, "prompt-file"));
    });

    test(`${name}: same schema as ${task["workflow"]}`, () => {
      const schema = agentStepInput(workflow, "schema-file") ?? "";
      if (schema.startsWith(RUNNER_TEMP)) {
        // Made by the claim job and shipped in the agent-inputs artifact: read from the downloaded artifact.
        const file = schema.slice(RUNNER_TEMP.length);
        assert.equal(task["schema"], `@inputs/${file}`);
        assert.ok(uploadedInputs(workflow).includes(schema), `${schema} is not in the agent-inputs artifact`);
      } else if (schema.startsWith("${{ steps.")) {
        // Chosen by an earlier step (factory-agent-step.yml: the drill swaps it); the no-drill choice.
        assert.ok(workflow.includes(`echo "schema=${task["schema"] ?? ""}"`), `${schema} is never ${task["schema"]}`);
      } else {
        assert.equal(task["schema"], schema);
      }
    });

    test(`${name}: input files where the agent-inputs artifact puts them`, () => {
      const inputDir = agentStepInput(workflow, "input-dir") ?? "";
      const uploaded = uploadedInputs(workflow);
      // One folder uploaded: its files sit at the artifact's root. Several paths: under their common parent.
      const expected = uploaded.length > 1 ? inputDir.slice(RUNNER_TEMP.length) : ".";
      assert.equal(task["inputs_sub"], expected);
    });

    test(`${name}: same commit rule as ${task["workflow"]}`, () => {
      assert.equal(task["commit_required"], agentStepInput(workflow, "commit-required") ?? "true");
    });
  }

  test("only the review must read a file, the base branch's standards (#105): the same rule here and on the runner", () => {
    for (const [name, task] of tasks()) {
      const onRunner = agentStepInput(read(`.github/workflows/${task["workflow"]}`), "must-read");
      assert.equal(onRunner, name === "review" ? "standards.md" : undefined, name);
      assert.equal(task["must_read"], onRunner, name);
    }
  });

  test("the container gets the model token and no other variable (spec §6 item 6)", () => {
    const passed = [...script.matchAll(/(?:^|\s)(?:-e|--env)[ =](\S+)/gm)].map((match) => match[1]);
    assert.deepEqual(passed, ["CLAUDE_CODE_OAUTH_TOKEN"]);
    assert.doesNotMatch(script, /--env-file/);
  });
});
