// The agent step's decisions (docs/factory/spec.md §3 "Agent harness", §7 step 13): pure functions, no I/O.
// scripts/factory/agent-step.ts runs the Claude Code CLI and feeds these.

/**
 * The JSON Schema subset the factory's answer schemas use. Anything outside it is refused when the schema is
 * read (schemaProblems), so a schema can never ask for a check this validator silently skips.
 */
export interface JsonSchema {
  type: "object" | "array" | "string" | "integer" | "number" | "boolean";
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: false;
  items?: JsonSchema;
  maxItems?: number;
  enum?: string[];
  maxLength?: number;
  description?: string;
}

const KEYWORDS = new Set([
  "type",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "maxItems",
  "enum",
  "maxLength",
  "description",
]);
const TYPES = new Set(["object", "array", "string", "integer", "number", "boolean"]);

/** Parse at the edge: what keeps a schema file read from disk from being used as a JsonSchema. Empty when none. */
export function schemaProblems(schema: unknown, path = "$"): string[] {
  if (typeof schema !== "object" || schema === null || Array.isArray(schema)) {
    return [`${path}: a schema must be an object`];
  }
  const node = schema as Record<string, unknown>;
  const own = [
    ...Object.keys(node)
      .filter((keyword) => !KEYWORDS.has(keyword))
      .map((keyword) => `${path}: ${keyword} is not supported`),
    ...(TYPES.has(node["type"] as string) ? [] : [`${path}: type ${String(node["type"])} is not supported`]),
    ...("additionalProperties" in node && node["additionalProperties"] !== false
      ? [`${path}: additionalProperties may only be false`]
      : []),
  ];
  const properties = Object.entries((node["properties"] ?? {}) as Record<string, unknown>).flatMap(([name, child]) =>
    schemaProblems(child, `${path}.${name}`),
  );
  const items = node["items"] === undefined ? [] : schemaProblems(node["items"], `${path}[]`);
  return [...own, ...properties, ...items];
}

export type Validation = { ok: true; answer: unknown } | { ok: false; errors: string[] };

/** Reads the CLI's `--output-format json` output and checks its `result` (the model's reply) against the schema. */
export function validateAnswer(schema: JsonSchema, cliOutput: string): Validation {
  const cli = parseJson(cliOutput) as { is_error?: boolean; subtype?: string; result?: unknown } | undefined;
  if (typeof cli !== "object" || cli === null) {
    return { ok: false, errors: [`the CLI output is not a JSON result: ${excerpt(cliOutput)}`] };
  }
  if (cli.is_error === true || typeof cli.result !== "string") {
    return { ok: false, errors: [`the CLI run ended in ${cli.subtype ?? "an error"}`] };
  }
  const answer = parseJson(unfence(cli.result));
  if (answer === undefined) {
    return { ok: false, errors: [`the reply is not JSON: ${excerpt(cli.result)}`] };
  }
  const errors = check(schema, answer, "$");
  return errors.length === 0 ? { ok: true, answer } : { ok: false, errors };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** The body of a reply wrapped in one ``` or ```json code block; any other reply as is. */
function unfence(reply: string): string {
  const text = reply.trim();
  const firstLineEnd = text.indexOf("\n");
  const opening = firstLineEnd === -1 ? "" : text.slice(0, firstLineEnd).trim();
  const closing = "\n```";
  if ((opening !== "```" && opening !== "```json") || !text.endsWith(closing)) {
    return reply;
  }
  return text.slice(firstLineEnd + 1, text.length - closing.length);
}

/** First 200 characters, one line: enough to see what came back without flooding the log or the prompt. */
function excerpt(text: string): string {
  const line = text.trim().replaceAll(/\s+/g, " ");
  return line.length > 200 ? `${line.slice(0, 200)}…` : line;
}

function check(schema: JsonSchema, value: unknown, path: string): string[] {
  const typeError = checkType(schema.type, value);
  if (typeError !== undefined) {
    return [`${path}: ${typeError}`];
  }
  if (schema.enum !== undefined && !schema.enum.includes(value as string)) {
    return [`${path}: must be one of ${schema.enum.join(", ")}`];
  }
  if (typeof value === "string" && schema.maxLength !== undefined && value.length > schema.maxLength) {
    return [`${path}: must be at most ${schema.maxLength} characters`];
  }
  if (Array.isArray(value)) {
    return checkArray(schema, value, path);
  }
  if (schema.type === "object") {
    return checkObject(schema, value as Record<string, unknown>, path);
  }
  return [];
}

function checkType(type: JsonSchema["type"], value: unknown): string | undefined {
  const matches: Record<JsonSchema["type"], (v: unknown) => boolean> = {
    object: (v) => typeof v === "object" && v !== null && !Array.isArray(v),
    array: Array.isArray,
    string: (v) => typeof v === "string",
    integer: Number.isInteger,
    number: (v) => typeof v === "number" && Number.isFinite(v),
    boolean: (v) => typeof v === "boolean",
  };
  const article = type === "object" || type === "array" || type === "integer" ? "an" : "a";
  return matches[type](value) ? undefined : `must be ${article} ${type}`;
}

function checkArray(schema: JsonSchema, value: unknown[], path: string): string[] {
  const tooMany =
    schema.maxItems !== undefined && value.length > schema.maxItems
      ? [`${path}: must have at most ${schema.maxItems} items`]
      : [];
  const items = schema.items;
  const itemErrors = items === undefined ? [] : value.flatMap((item, i) => check(items, item, `${path}[${i}]`));
  return [...tooMany, ...itemErrors];
}

function checkObject(schema: JsonSchema, value: Record<string, unknown>, path: string): string[] {
  const properties = schema.properties ?? {};
  const known = Object.entries(properties).flatMap(([name, property]) =>
    name in value ? check(property, value[name], `${path}.${name}`) : [],
  );
  const missing = (schema.required ?? []).filter((name) => !(name in value)).map((name) => `${path}.${name}: is required`);
  const extra =
    schema.additionalProperties === false
      ? Object.keys(value)
          .filter((name) => !(name in properties))
          .map((name) => `${path}.${name}: is not allowed`)
      : [];
  return [...known, ...missing, ...extra];
}

/** Closes every answer prompt, first and retry alike. */
const REPLY_RULE = "Reply with only the JSON object: no prose, no code fence. Do not change any file.";

/** The first answer pass's prompt (spec §3): the schema, and the rule that only the JSON object counts. */
export function answerPrompt(schemaText: string): string {
  return (
    "The work is over. Report on it now as a single JSON object matching this JSON Schema:\n\n" +
    `${schemaText.trim()}\n\n` +
    REPLY_RULE
  );
}

/** Spec §3: a wrong answer is retried with its errors, twice at most. */
export const ANSWER_RETRIES = 2;

export type AnswerStep =
  | { kind: "accept"; answer: unknown }
  | { kind: "retry"; prompt: string }
  | { kind: "fail"; reason: string };

/** After answer pass `attempt` (1-based): keep the answer, resume the session with its errors, or fail red. */
export function planAnswer(attempt: number, validation: Validation): AnswerStep {
  if (validation.ok) {
    return { kind: "accept", answer: validation.answer };
  }
  if (attempt > ANSWER_RETRIES) {
    return {
      kind: "fail",
      reason: `no valid answer after ${attempt} attempts; last errors: ${validation.errors.join("; ")}`,
    };
  }
  return {
    kind: "retry",
    prompt:
      "Your answer did not match the schema:\n" +
      validation.errors.map((error) => "- " + error + "\n").join("") +
      REPLY_RULE,
  };
}

const AGENT_ENV_NAMES = new Set(["CLAUDE_CODE_OAUTH_TOKEN", "HOME", "PATH", "NUGET_PACKAGES"]);
const AGENT_ENV_PREFIXES = ["DOTNET_"];

/**
 * Spec §6 item 6: the environment the agent process gets. Only the model token and what builds and tests need;
 * no GitHub token of any kind (GITHUB_TOKEN, GH_TOKEN, the runner's ACTIONS_* tokens) and no App key.
 */
export function agentEnv(runner: Readonly<Record<string, string | undefined>>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(runner).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined &&
        (AGENT_ENV_NAMES.has(entry[0]) || AGENT_ENV_PREFIXES.some((prefix) => entry[0].startsWith(prefix))),
    ),
  );
}

/**
 * Spec §7 step 13: the agent's work counts only as commits on a clean tree; a blocked answer needs no commit.
 * `porcelain` is `git status --porcelain` after the run; empty list when the work is acceptable.
 */
export function verifyWork(answer: unknown, baseSha: string, headSha: string, porcelain: string): string[] {
  // A blocked answer may come with no commit (the work could not be done); the caller acts on the answer.
  const blocked = typeof answer === "object" && answer !== null && (answer as { status?: unknown }).status === "blocked";
  const uncommitted = porcelain
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => line.slice(3));
  return [
    ...(headSha === baseSha && !blocked ? [`no commit: HEAD is still ${baseSha}`] : []),
    ...(uncommitted.length > 0 ? [`dirty tree: uncommitted changes left behind: ${uncommitted.join(", ")}`] : []),
  ];
}
