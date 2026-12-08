// Entry point of the agent step (.github/actions/agent-step, spec §3 "Agent harness", §7 step 13).
// One sub-command per step; the decisions live in agent.ts, behind tests.
//
//   node agent-step.ts inputs   trusted sender and issue author, then the issue as input files.
//                               Needs GH_TOKEN (issues: read), FACTORY_TRUSTED_IDS, ISSUE, INPUT_DIR
//   node agent-step.ts run      work pass, then answer passes validated against the schema (2 retries).
//                               Needs CLAUDE_CODE_OAUTH_TOKEN, PROMPT_FILE, SCHEMA_FILE, INPUT_DIR, OUT_DIR
//   node agent-step.ts verify   at least one commit since BASE_SHA and a clean tree. Needs BASE_SHA
//
// The action copies scripts/factory out of the work tree before the agent runs and calls this copy, so the
// agent cannot rewrite the checks that judge it.

import { spawnSync } from "node:child_process";
import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentEnv, planAnswer, schemaProblems, validateAnswer, verifyWork, type JsonSchema } from "./agent.ts";
import { gate } from "./decisions.ts";
import { readIssueText } from "./github.ts";

function env(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") {
    throw new Error(`${name} is not set`);
  }
  return value;
}

function output(name: string, value: string): void {
  appendFileSync(env("GITHUB_OUTPUT"), `${name}=${value}\n`);
}

function summary(line: string): void {
  console.log(line);
  appendFileSync(env("GITHUB_STEP_SUMMARY"), `${line}\n`);
}

function fail(line: string): never {
  summary(line);
  console.log(`::error::${line}`);
  process.exit(1);
}

function git(...args: string[]): string {
  const result = spawnSync("git", args, { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  }
  return result.stdout;
}

interface CliPass {
  /** Last `result` message of the pass (stream-json) or the whole output (json); undefined if none came. */
  result: { session_id?: string; is_error?: boolean; subtype?: string; num_turns?: number } | undefined;
  stdout: string;
  seconds: number;
}

/**
 * One `claude -p` call: prompt on stdin, output and errors into files under OUT_DIR (the transcript artifact).
 * Runs with agentEnv(): the model token and build variables only, no GitHub token.
 */
function claude(name: string, prompt: string, args: string[]): CliPass {
  const outDir = env("OUT_DIR");
  const stdoutPath = join(outDir, `${name}.out`);
  const stdoutFd = openSync(stdoutPath, "w");
  const stderrFd = openSync(join(outDir, `${name}.err`), "w");
  const started = Date.now();
  const run = spawnSync("claude", ["-p", "--permission-mode", "bypassPermissions", ...args], {
    input: prompt,
    stdio: ["pipe", stdoutFd, stderrFd],
    env: agentEnv(process.env),
  });
  closeSync(stdoutFd);
  closeSync(stderrFd);
  const seconds = Math.round((Date.now() - started) / 1000);
  if (run.error !== undefined) {
    fail(`${name}: could not start claude: ${run.error.message}`);
  }
  const stdout = readFileSync(stdoutPath, "utf8");
  const lastResult = stdout
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as CliPass["result"] & { type?: string })
    .findLast((message) => message.type === "result");
  summary(`${name}: exit ${run.status ?? "none"}, ${seconds} s, ${lastResult?.num_turns ?? "?"} turns, ${lastResult?.subtype ?? "no result"}`);
  return { result: lastResult, stdout, seconds };
}

/** The first answer prompt: the schema, and the rule that only the JSON object counts. */
function answerPrompt(schemaText: string): string {
  return (
    "The work is over. Report on it now as a single JSON object matching this JSON Schema:\n\n" +
    `${schemaText.trim()}\n\n` +
    "Reply with only the JSON object: no prose, no code fence. Do not change any file."
  );
}

function readSchema(path: string): { schema: JsonSchema; text: string } {
  const text = readFileSync(path, "utf8");
  const parsed: unknown = JSON.parse(text);
  const problems = schemaProblems(parsed);
  if (problems.length > 0) {
    fail(`schema ${path}: ${problems.join("; ")}`);
  }
  return { schema: parsed as JsonSchema, text };
}

async function inputs(): Promise<void> {
  const event = JSON.parse(readFileSync(env("GITHUB_EVENT_PATH"), "utf8")) as { sender: { id: number } };
  const trustedIds = process.env["FACTORY_TRUSTED_IDS"] ?? "";
  const sender = gate(event.sender.id, trustedIds);
  if (!sender.go) {
    fail(`inputs: refused, ${sender.reason ?? ""}`);
  }
  const issueNumber = Number(env("ISSUE"));
  const issue = await readIssueText(
    { apiUrl: env("GITHUB_API_URL"), repo: env("GITHUB_REPOSITORY"), token: env("GH_TOKEN") },
    issueNumber,
  );
  if (issue.isPullRequest) {
    fail(`inputs: #${issueNumber} is a pull request, not an issue`);
  }
  // Spec §6 item 3: issue text reaches the agent only when a trusted person wrote it.
  const author = gate(issue.authorId, trustedIds);
  if (!author.go) {
    fail(`inputs: refused, issue author: ${author.reason ?? ""}`);
  }
  const inputDir = env("INPUT_DIR");
  mkdirSync(inputDir, { recursive: true });
  writeFileSync(join(inputDir, "issue.md"), `# ${issue.title} (#${issueNumber})\n\n${issue.body}\n`);
  summary(`inputs: issue #${issueNumber} by trusted author ${issue.authorId} written to ${inputDir}/issue.md`);
}

function run(): void {
  const outDir = env("OUT_DIR");
  const inputDir = env("INPUT_DIR");
  mkdirSync(outDir, { recursive: true });
  const { schema, text: schemaText } = readSchema(env("SCHEMA_FILE"));
  const prompt = `${readFileSync(env("PROMPT_FILE"), "utf8").trim()}\n\nYour input files are in ${inputDir}.\n`;

  const work = claude("work", prompt, ["--output-format", "stream-json", "--verbose", "--add-dir", inputDir]);
  const sessionId = work.result?.session_id;
  if (sessionId === undefined || work.result?.is_error === true) {
    fail(`work: the pass ended without a successful result (${work.result?.subtype ?? "no result message"}); see the transcript`);
  }
  output("work-seconds", String(work.seconds));

  // Spec §3: the structured answer is a second pass over the same session, with no tools.
  let answerText = answerPrompt(schemaText);
  for (let attempt = 1; ; attempt++) {
    const pass = claude(`answer-${attempt}`, answerText, ["--resume", sessionId, "--output-format", "json", "--tools", ""]);
    const validation = validateAnswer(schema, pass.stdout);
    const step = planAnswer(attempt, validation);
    if (!validation.ok) {
      summary(`answer-${attempt}: invalid: ${validation.errors.join("; ")}`);
    }
    if (step.kind === "accept") {
      const answerFile = join(outDir, "answer.json");
      writeFileSync(answerFile, `${JSON.stringify(step.answer, null, 2)}\n`);
      output("answer-file", answerFile);
      summary(`answer-${attempt}: valid, written to ${answerFile}`);
      return;
    }
    if (step.kind === "fail") {
      fail(`answer: ${step.reason}`);
    }
    answerText = step.prompt;
  }
}

function verify(): void {
  const baseSha = env("BASE_SHA");
  const problems = verifyWork(baseSha, git("rev-parse", "HEAD").trim(), git("status", "--porcelain"));
  if (problems.length > 0) {
    fail(`verify: ${problems.join("; ")}`);
  }
  summary(`verify: ${git("rev-list", "--count", `${baseSha}..HEAD`).trim()} commit(s), clean tree`);
}

const command = process.argv[2];
switch (command) {
  case "inputs":
    await inputs();
    break;
  case "run":
    run();
    break;
  case "verify":
    verify();
    break;
  default:
    console.error(`usage: node agent-step.ts inputs|run|verify (got '${command ?? ""}')`);
    process.exit(2);
}
