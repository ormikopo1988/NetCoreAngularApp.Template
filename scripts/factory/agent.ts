// The agent step's decisions (docs/factory/spec.md §3 "Agent harness", §7 step 13): pure functions, no I/O.
// scripts/factory/agent-step.ts runs the Claude Code CLI and feeds these.

import { parseJson, protectedPaths } from "./decisions.ts";

/**
 * The answer pass's prompt (spec §3). The schema itself travels as `--json-schema`: the CLI hands the model a
 * StructuredOutput tool, validates each call against the schema and asks again on a mismatch.
 */
export const ANSWER_PROMPT = "The work is over. Report on it now through the structured output. Do not change any file.";

/**
 * Spec §3: a wrong answer is retried with its errors, twice at most: three answers in all. The CLI does the
 * retrying; this is the value of its MAX_STRUCTURED_OUTPUT_RETRIES (default 5), which counts attempts, first
 * answer included (seen: at 2 it reported "after 2 attempts", run 48104785164).
 */
export const ANSWER_ATTEMPTS = 3;

export type Answer = { ok: true; answer: unknown } | { ok: false; reason: string };

/** Reads the CLI's `--output-format json --json-schema` output: the validated answer, or why there is none. */
export function readAnswer(cliOutput: string): Answer {
  const cli = parseJson(cliOutput) as
    | { is_error?: boolean; subtype?: string; errors?: unknown; structured_output?: unknown }
    | undefined;
  if (typeof cli !== "object" || cli === null) {
    return { ok: false, reason: `the CLI output is not a JSON result: ${excerpt(cliOutput)}` };
  }
  if (cli.is_error === true) {
    // The CLI's own words, e.g. error_max_structured_output_retries: "Failed to provide valid structured output
    // after 3 attempts — last StructuredOutput error: ...".
    const errors = Array.isArray(cli.errors) ? cli.errors.map(String) : [];
    const detail = errors.length > 0 ? `: ${errors.join("; ")}` : "";
    return {
      ok: false,
      reason: `the CLI run ended in ${cli.subtype ?? "an error"}${detail}`,
    };
  }
  if (cli.structured_output === undefined) {
    return { ok: false, reason: "the CLI run ended without a structured answer" };
  }
  return { ok: true, answer: cli.structured_output };
}

interface StreamMessage {
  type?: string;
  /** The Agent call a subagent's message belongs to; null in the main session. */
  parent_tool_use_id?: string | null;
  message?: { content?: unknown };
}

/** The text of every tool result the main session got, from a pass's `--output-format stream-json` output. */
function toolResults(transcript: string): string[] {
  return transcript
    .split("\n")
    .map((line) => parseJson(line) as StreamMessage | undefined)
    .filter((message) => message?.type === "user" && (message.parent_tool_use_id ?? null) === null)
    .flatMap((message) => (Array.isArray(message?.message?.content) ? (message.message.content as unknown[]) : []))
    .map((block) => block as { type?: string; content?: string | { text?: string }[] })
    .filter((block) => block.type === "tool_result")
    .map((block) => (Array.isArray(block.content) ? block.content.map((part) => part.text ?? "").join("\n") : (block.content ?? "")));
}

/**
 * Spec §5 Review (#105): the lines of an input file that no tool result showed the agent; none when it read the file
 * in full. By content, not by command: an agent that only lists the folder, greps the headings or says it read the
 * file has not seen the rules' text.
 */
export function unreadLines(transcript: string, text: string): string[] {
  const seen = toolResults(transcript).join("\n");
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !seen.includes(line));
}

/** First 200 characters, one line: enough to see what came back without flooding the log. */
function excerpt(text: string): string {
  const line = text.trim().replaceAll(/\s+/g, " ");
  return line.length > 200 ? `${line.slice(0, 200)}…` : line;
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
 * Spec §6 item 8: the commits change no protected path, so nothing after this step pushes one.
 * `porcelain` is `git status --porcelain` after the run; `changed` is `git diff --name-only --no-renames
 * <base>..HEAD` (no rename detection: a file moved out of a protected folder is listed under its old path too).
 * `commitRequired: false` (review): fix commits are optional, so no commit is fine whatever the answer.
 * Empty list when the work is acceptable.
 */
export function verifyWork(
  answer: unknown,
  baseSha: string,
  headSha: string,
  porcelain: string,
  changed: readonly string[],
  { commitRequired = true }: { commitRequired?: boolean } = {},
): string[] {
  // A blocked answer may come with no commit (the work could not be done); the caller acts on the answer.
  const blocked = typeof answer === "object" && answer !== null && (answer as { status?: unknown }).status === "blocked";
  const uncommitted = porcelain
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => line.slice(3));
  const touched = protectedPaths(changed);
  return [
    ...(headSha === baseSha && commitRequired && !blocked ? [`no commit: HEAD is still ${baseSha}`] : []),
    ...(uncommitted.length > 0 ? [`dirty tree: uncommitted changes left behind: ${uncommitted.join(", ")}`] : []),
    ...(touched.length > 0 ? [`protected paths changed (spec §6 item 8): ${touched.join(", ")}`] : []),
  ];
}
