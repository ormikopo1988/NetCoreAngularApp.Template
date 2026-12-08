import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agentEnv, answerPrompt, planAnswer, verifyWork, schemaProblems, validateAnswer, type JsonSchema } from "./agent.ts";

/** Spec §5 implement: `{status: done|blocked, summary, blocked_reason?}`. */
const IMPLEMENT: JsonSchema = {
  type: "object",
  properties: {
    status: { type: "string", enum: ["done", "blocked"] },
    summary: { type: "string", maxLength: 2000 },
    blocked_reason: { type: "string" },
  },
  required: ["status", "summary"],
  additionalProperties: false,
};

/** What `claude -p --output-format json` prints, with `result` holding the model's last reply. */
function cliOutput(result: string, overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ type: "result", subtype: "success", is_error: false, result, session_id: "s-1", ...overrides });
}

describe("verifyWork", () => {
  const done = { status: "done", summary: "s" };
  const blocked = { status: "blocked", summary: "s", blocked_reason: "needs a protected file" };

  test("passes when the agent committed and left the tree clean", () => {
    assert.deepEqual(verifyWork(done, "aaa", "bbb", ""), []);
  });

  test("fails when nothing was committed", () => {
    assert.deepEqual(verifyWork(done, "aaa", "aaa", ""), ["no commit: HEAD is still aaa"]);
  });

  test("fails on a dirty tree, listing what was left", () => {
    assert.deepEqual(verifyWork(done, "aaa", "bbb", " M src/a.cs\n?? tmp.txt\n"), [
      "dirty tree: uncommitted changes left behind: src/a.cs, tmp.txt",
    ]);
  });

  test("reports both when nothing was committed and the tree is dirty", () => {
    assert.equal(verifyWork(done, "aaa", "aaa", "?? x\n").length, 2);
  });

  test("lets a blocked answer pass without a commit: the caller acts on the answer", () => {
    assert.deepEqual(verifyWork(blocked, "aaa", "aaa", ""), []);
  });

  test("still wants a clean tree from a blocked answer", () => {
    assert.deepEqual(verifyWork(blocked, "aaa", "aaa", "?? tmp.txt\n"), [
      "dirty tree: uncommitted changes left behind: tmp.txt",
    ]);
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

describe("answerPrompt", () => {
  test("asks for the report as one JSON object matching the schema, with no tools and no files changed", () => {
    assert.equal(
      answerPrompt('{ "type": "object" }\n'),
      "The work is over. Report on it now as a single JSON object matching this JSON Schema:\n\n" +
        '{ "type": "object" }\n\n' +
        "Reply with only the JSON object: no prose, no code fence. Do not change any file.",
    );
  });
});

describe("planAnswer", () => {
  const invalid = { ok: false as const, errors: ["$.status: is required", "$.extra: is not allowed"] };

  test("accepts a valid answer on any attempt", () => {
    assert.deepEqual(planAnswer(3, { ok: true, answer: { status: "done" } }), {
      kind: "accept",
      answer: { status: "done" },
    });
  });

  test("retries an invalid answer, telling the model every error, while retries remain", () => {
    assert.deepEqual(planAnswer(1, invalid), {
      kind: "retry",
      prompt:
        "Your answer did not match the schema:\n- $.status: is required\n- $.extra: is not allowed\n" +
        "Reply with only the JSON object: no prose, no code fence. Do not change any file.",
    });
    assert.equal(planAnswer(2, invalid).kind, "retry");
  });

  test("fails after the second retry is still invalid: three answers in all", () => {
    assert.deepEqual(planAnswer(3, invalid), {
      kind: "fail",
      reason: "no valid answer after 3 attempts; last errors: $.status: is required; $.extra: is not allowed",
    });
  });
});

describe("schemaProblems", () => {
  test("accepts the implement schema", () => {
    assert.deepEqual(schemaProblems(IMPLEMENT), []);
  });

  test("names keywords outside the supported subset, nested ones too, so none is skipped silently", () => {
    const schema = {
      type: "object",
      oneOf: [],
      properties: { findings: { type: "array", items: { type: "string", pattern: "^a" } }, n: { type: "null" } },
      additionalProperties: true,
    };

    assert.deepEqual(schemaProblems(schema), [
      "$: oneOf is not supported",
      "$: additionalProperties may only be false",
      "$.findings[]: pattern is not supported",
      "$.n: type null is not supported",
    ]);
  });
});

describe("shipped schemas", () => {
  const load = (name: string): unknown => JSON.parse(readFileSync(new URL(`schemas/${name}`, import.meta.url), "utf8"));

  test("the implement schema is in the supported subset and equals spec §5", () => {
    assert.deepEqual(schemaProblems(load("implement.schema.json")), []);
    assert.equal(validateAnswer(load("implement.schema.json") as JsonSchema, cliOutput('{"status":"done","summary":"s"}')).ok, true);
  });

  test("the drill schema is in the supported subset and no answer can match it", () => {
    const drill = load("drill-unsatisfiable.schema.json");

    assert.deepEqual(schemaProblems(drill), []);
    assert.equal(validateAnswer(drill as JsonSchema, cliOutput('{"status":"done"}')).ok, false);
    assert.equal(validateAnswer(drill as JsonSchema, cliOutput('{"status":"done","never_set":1}')).ok, false);
  });
});

describe("validateAnswer", () => {
  test("accepts a reply that is a JSON object matching the schema", () => {
    const validation = validateAnswer(IMPLEMENT, cliOutput('{"status":"done","summary":"Added the line."}'));

    assert.deepEqual(validation, { ok: true, answer: { status: "done", summary: "Added the line." } });
  });

  test("reads a reply fenced as a json code block", () => {
    const validation = validateAnswer(IMPLEMENT, cliOutput('```json\n{"status":"blocked","summary":"s","blocked_reason":"r"}\n```\n'));

    assert.deepEqual(validation, { ok: true, answer: { status: "blocked", summary: "s", blocked_reason: "r" } });
  });

  test("refuses a reply that is not JSON, quoting its start", () => {
    const validation = validateAnswer(IMPLEMENT, cliOutput("Done! I added the line."));

    assert.deepEqual(validation, { ok: false, errors: ["the reply is not JSON: Done! I added the line."] });
  });

  test("refuses a CLI run that ended in an error, naming its subtype", () => {
    const validation = validateAnswer(IMPLEMENT, cliOutput("", { subtype: "error_max_turns", is_error: true }));

    assert.deepEqual(validation, { ok: false, errors: ["the CLI run ended in error_max_turns"] });
  });

  test("refuses CLI output that is not the JSON result object", () => {
    const validation = validateAnswer(IMPLEMENT, "Error: not logged in");

    assert.deepEqual(validation, { ok: false, errors: ["the CLI output is not a JSON result: Error: not logged in"] });
  });

  test("names every violation by its path, so the retry prompt can tell the model what to fix", () => {
    const validation = validateAnswer(IMPLEMENT, cliOutput('{"status":"maybe","extra":1}'));

    assert.deepEqual(validation, {
      ok: false,
      errors: [
        "$.status: must be one of done, blocked",
        "$.summary: is required",
        "$.extra: is not allowed",
      ],
    });
  });

  test("checks types, lengths and array items", () => {
    const schema: JsonSchema = {
      type: "object",
      properties: {
        findings: { type: "array", maxItems: 1, items: { type: "string", maxLength: 3 } },
        line: { type: "integer" },
        pass: { type: "boolean" },
      },
    };

    const validation = validateAnswer(schema, cliOutput('{"findings":["abcd",7],"line":1.5,"pass":"yes"}'));

    assert.deepEqual(validation, {
      ok: false,
      errors: [
        "$.findings: must have at most 1 items",
        "$.findings[0]: must be at most 3 characters",
        "$.findings[1]: must be a string",
        "$.line: must be an integer",
        "$.pass: must be a boolean",
      ],
    });
  });
});
