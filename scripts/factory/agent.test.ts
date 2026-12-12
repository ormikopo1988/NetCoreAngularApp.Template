import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agentEnv, ANSWER_ATTEMPTS, readAnswer, unreadLines, verifyWork } from "./agent.ts";

/** What `claude -p --output-format json --json-schema` prints; `structured_output` holds the validated answer. */
function cliOutput(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "", session_id: "s-1", ...overrides });
}

describe("verifyWork", () => {
  const done = { status: "done", summary: "s" };
  const blocked = { status: "blocked", summary: "s", blocked_reason: "needs a protected file" };

  test("passes when the agent committed and left the tree clean", () => {
    assert.deepEqual(verifyWork(done, "aaa", "bbb", "", []), []);
  });

  test("fails when nothing was committed", () => {
    assert.deepEqual(verifyWork(done, "aaa", "aaa", "", []), ["no commit: HEAD is still aaa"]);
  });

  test("fails on a dirty tree, listing what was left", () => {
    assert.deepEqual(verifyWork(done, "aaa", "bbb", " M src/a.cs\n?? tmp.txt\n", []), [
      "dirty tree: uncommitted changes left behind: src/a.cs, tmp.txt",
    ]);
  });

  test("reports both when nothing was committed and the tree is dirty", () => {
    assert.equal(verifyWork(done, "aaa", "aaa", "?? x\n", []).length, 2);
  });

  test("lets a blocked answer pass without a commit: the caller acts on the answer", () => {
    assert.deepEqual(verifyWork(blocked, "aaa", "aaa", "", []), []);
  });

  test("fails when the commits touch a protected path, naming each one", () => {
    const changed = ["README.md", ".github/workflows/build.yml", "scripts/factory/decisions.ts"];

    assert.deepEqual(verifyWork(done, "aaa", "bbb", "", changed), [
      "protected paths changed (spec §6 item 8): .github/workflows/build.yml, scripts/factory/decisions.ts",
    ]);
  });

  test("lets a review pass without a commit: fix commits are optional there", () => {
    const verdict = { verdict: "pass", findings: [] };

    assert.deepEqual(verifyWork(verdict, "aaa", "aaa", "", [], { commitRequired: false }), []);
  });

  test("still checks a review's tree and its fix commits' paths", () => {
    assert.deepEqual(verifyWork({}, "aaa", "bbb", "?? x\n", [".githooks/pre-commit"], { commitRequired: false }), [
      "dirty tree: uncommitted changes left behind: x",
      "protected paths changed (spec §6 item 8): .githooks/pre-commit",
    ]);
  });

  test("still wants a clean tree from a blocked answer", () => {
    assert.deepEqual(verifyWork(blocked, "aaa", "aaa", "?? tmp.txt\n", []), [
      "dirty tree: uncommitted changes left behind: tmp.txt",
    ]);
  });
});

describe("unreadLines", () => {
  const rules = "# Standards\n\n## Inject the clock\n\nUse `TimeProvider`.\n";
  /** The work pass's stream-json: one tool result, in the main session unless `parent` names a subagent's call. */
  const transcript = (content: unknown, parent: string | null = null): string =>
    [
      JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: rules }] } }),
      JSON.stringify({ type: "user", parent_tool_use_id: parent, message: { content: [{ type: "tool_result", content }] } }),
      JSON.stringify({ type: "result", subtype: "success" }),
    ].join("\n");

  test("none when a tool result shows the whole file, line numbers or not (#105)", () => {
    const numbered = "1\t# Standards\n2\t\n3\t## Inject the clock\n4\t\n5\tUse `TimeProvider`.";

    assert.deepEqual(unreadLines(transcript(rules), rules), []);
    assert.deepEqual(unreadLines(transcript([{ type: "text", text: numbered }]), rules), []);
  });

  test("none when the work tree's copy has CRLF line ends", () => {
    assert.deepEqual(unreadLines(transcript(rules), rules.replaceAll("\n", "\r\n")), []);
  });

  test("lists the rules' text when only the headings were looked at", () => {
    assert.deepEqual(unreadLines(transcript("## Inject the clock"), rules), ["# Standards", "Use `TimeProvider`."]);
  });

  test("counts only what a tool showed the main session: not its own words, not a subagent's read", () => {
    assert.equal(unreadLines(transcript("comments.md\nstandards.md"), rules).length, 3);
    assert.equal(unreadLines(transcript(rules, "toolu_1"), rules).length, 3);
  });
});

describe("agentEnv", () => {
  test("keeps exactly spec §6 item 6's list: the model token, HOME, PATH, DOTNET_*, NUGET_PACKAGES", () => {
    const runner = {
      CLAUDE_CODE_OAUTH_TOKEN: "model",
      HOME: "/home/runner",
      PATH: "/usr/bin",
      LANG: "C.UTF-8",
      TMPDIR: "/tmp",
      DOTNET_ROOT: "/usr/share/dotnet",
      NUGET_PACKAGES: "/home/runner/.nuget/packages",
      NUGET_AUTH_TOKEN: "feed",
      GITHUB_TOKEN: "ghs_x",
      GH_TOKEN: "ghs_y",
      ACTIONS_RUNTIME_TOKEN: "rt",
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: "oidc",
      FACTORY_APP_PRIVATE_KEY: "pem",
      GITHUB_ACTIONS: "true",
      MY_DOTNET_THING: "x",
      UNSET: undefined,
    };

    assert.deepEqual(agentEnv(runner), {
      CLAUDE_CODE_OAUTH_TOKEN: "model",
      HOME: "/home/runner",
      PATH: "/usr/bin",
      DOTNET_ROOT: "/usr/share/dotnet",
      NUGET_PACKAGES: "/home/runner/.nuget/packages",
    });
  });
});

describe("readAnswer", () => {
  test("returns the structured output the CLI validated", () => {
    const output = cliOutput({ structured_output: { status: "done", summary: "Added the line." } });

    assert.deepEqual(readAnswer(output), { ok: true, answer: { status: "done", summary: "Added the line." } });
  });

  test("fails when the CLI ran out of attempts, quoting its errors", () => {
    const output = cliOutput({
      subtype: "error_max_structured_output_retries",
      is_error: true,
      errors: ["Failed to provide valid structured output after 3 attempts — last StructuredOutput error: x"],
    });

    assert.deepEqual(readAnswer(output), {
      ok: false,
      reason:
        "the CLI run ended in error_max_structured_output_retries: " +
        "Failed to provide valid structured output after 3 attempts — last StructuredOutput error: x",
    });
  });

  test("asks the CLI for three answers in all: the first and spec §3's two retries", () => {
    assert.equal(ANSWER_ATTEMPTS, 3);
  });

  test("fails on any other CLI error, naming its subtype", () => {
    const output = cliOutput({ subtype: "error_max_turns", is_error: true });

    assert.deepEqual(readAnswer(output), { ok: false, reason: "the CLI run ended in error_max_turns" });
  });

  test("fails when a successful run carries no structured output", () => {
    assert.deepEqual(readAnswer(cliOutput()), { ok: false, reason: "the CLI run ended without a structured answer" });
  });

  test("fails on output that is not the JSON result object, quoting its start", () => {
    assert.deepEqual(readAnswer("Error: not logged in"), {
      ok: false,
      reason: "the CLI output is not a JSON result: Error: not logged in",
    });
  });
});

describe("shipped schemas", () => {
  const load = (name: string): { required?: string[]; properties?: Record<string, unknown>; additionalProperties?: boolean } =>
    JSON.parse(readFileSync(new URL(`schemas/${name}`, import.meta.url), "utf8"));

  test("the implement schema asks for spec §5's report: status and summary, nothing else", () => {
    const schema = load("implement.schema.json");

    assert.deepEqual(schema.required, ["status", "summary"]);
    assert.deepEqual(Object.keys(schema.properties ?? {}), ["status", "summary", "blocked_reason"]);
    assert.equal(schema.additionalProperties, false);
  });

  test("the drill schema requires a property it does not allow, so no answer can match it", () => {
    const schema = load("drill-unsatisfiable.schema.json");
    const unsatisfiable = (schema.required ?? []).filter((name) => !(name in (schema.properties ?? {})));

    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(unsatisfiable, ["never_set"]);
  });
});
