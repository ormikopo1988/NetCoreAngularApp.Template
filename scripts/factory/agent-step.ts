// Entry point of the agent step (.github/actions/agent-step, spec §3 "Agent harness", §7 step 13).
// One sub-command per step; the decisions live in agent.ts, behind tests.
//
//   node agent-step.ts inputs   trusted sender and issue author, then the issue and its trusted comments as input files.
//                               Needs GH_TOKEN (issues: read), FACTORY_TRUSTED_IDS, ISSUE, INPUT_DIR
//   node agent-step.ts run      work pass; answer pass the CLI validates against the schema (--json-schema,
//                               3 attempts); then at least one commit and a clean tree. Needs CLAUDE_CODE_OAUTH_TOKEN, PROMPT_FILE,
//                               SCHEMA_FILE, INPUT_DIR, OUT_DIR, CLAUDE_BIN, GIT_BIN (absolute paths); COMMIT_REQUIRED=false
//                               lets a run end with no commit (review)
//
// `run` judges the agent in the process that started it: this code, the prompt and the schema are read before
// the work pass, so edits the agent makes to them in the work tree change nothing about this run. (The agent
// shares the machine and could still tamper with the process: spec §6 known limits.)

import { spawnSync } from "node:child_process";
import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentEnv, ANSWER_PROMPT, ANSWER_ATTEMPTS, readAnswer, verifyWork } from "./agent.ts";
import { agentComments, gate } from "./decisions.ts";
import { readComments, readIssueText, type GitHubClient } from "./github.ts";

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
  // Absolute paths from the action (GIT_BIN, CLAUDE_BIN): no lookup through PATH, which the agent shares.
  const result = spawnSync(env("GIT_BIN"), args, { encoding: "utf8" });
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
 * Runs with agentEnv(): the model token and build variables only, no GitHub token; `extraEnv` adds CLI settings.
 */
function claude(name: string, prompt: string, args: string[], extraEnv: Record<string, string> = {}): CliPass {
  const outDir = env("OUT_DIR");
  const stdoutPath = join(outDir, `${name}.out`);
  const stdoutFd = openSync(stdoutPath, "w");
  const stderrFd = openSync(join(outDir, `${name}.err`), "w");
  const started = Date.now();
  const child = spawnSync(env("CLAUDE_BIN"), ["-p", "--permission-mode", "bypassPermissions", ...args], {
    input: prompt,
    stdio: ["pipe", stdoutFd, stderrFd],
    env: { ...agentEnv(process.env), ...extraEnv },
  });
  closeSync(stdoutFd);
  closeSync(stderrFd);
  const seconds = Math.round((Date.now() - started) / 1000);
  if (child.error !== undefined) {
    fail(`${name}: could not start claude: ${child.error.message}`);
  }
  const stdout = readFileSync(stdoutPath, "utf8");
  const lastResult = stdout
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as CliPass["result"] & { type?: string })
    .findLast((message) => message.type === "result");
  summary(`${name}: exit ${child.status ?? "none"}, ${seconds} s, ${lastResult?.num_turns ?? "?"} turns, ${lastResult?.subtype ?? "no result"}`);
  return { result: lastResult, stdout, seconds };
}

async function inputs(): Promise<void> {
  const event = JSON.parse(readFileSync(env("GITHUB_EVENT_PATH"), "utf8")) as { sender: { id: number } };
  const trustedIds = process.env["FACTORY_TRUSTED_IDS"] ?? "";
  const sender = gate(event.sender.id, trustedIds);
  if (!sender.go) {
    fail(`inputs: refused, ${sender.reason ?? ""}`);
  }
  const issueNumber = Number(env("ISSUE"));
  if (!Number.isInteger(issueNumber) || issueNumber < 1) {
    fail(`inputs: ISSUE '${env("ISSUE")}' is not an issue number`);
  }
  const gh: GitHubClient = {
    apiUrl: env("GITHUB_API_URL"),
    graphqlUrl: env("GITHUB_GRAPHQL_URL"),
    repo: env("GITHUB_REPOSITORY"),
    token: env("GH_TOKEN"),
  };
  const issue = await readIssueText(gh, issueNumber);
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
  // Spec §6 item 3: comments only from people with write access, without the factory's markers.
  const comments = agentComments(await readComments(gh, issueNumber));
  writeFileSync(
    join(inputDir, "comments.md"),
    comments.length === 0 ? "No comments.\n" : comments.map((c) => `## Comment by @${c.author}\n\n${c.body}\n`).join("\n"),
  );
  summary(
    `inputs: issue #${issueNumber} by trusted author ${issue.authorId} and ${comments.length} trusted comment(s) written to ${inputDir}`,
  );
}

function run(): void {
  const outDir = env("OUT_DIR");
  const inputDir = env("INPUT_DIR");
  mkdirSync(outDir, { recursive: true });
  // Parsed here so a broken schema fails before the work pass, not after it; the CLI checks it is a JSON Schema.
  const schema = JSON.stringify(JSON.parse(readFileSync(env("SCHEMA_FILE"), "utf8")));
  const prompt = `${readFileSync(env("PROMPT_FILE"), "utf8").trim()}\n\nYour input files are in ${inputDir}.\n`;
  const baseSha = git("rev-parse", "HEAD").trim();

  const work = claude("work", prompt, ["--output-format", "stream-json", "--verbose", "--add-dir", inputDir]);
  const sessionId = work.result?.session_id;
  if (sessionId === undefined || work.result?.is_error === true) {
    fail(`work: the pass ended without a successful result (${work.result?.subtype ?? "no result message"}); see the transcript`);
  }
  output("work-seconds", String(work.seconds));

  // Spec §3: the structured answer is a second pass over the same session, with no tools of its own. The CLI
  // validates it against the schema and retries with the errors; the transcript (answer.out) shows each attempt.
  const answer = claude(
    "answer",
    ANSWER_PROMPT,
    ["--resume", sessionId, "--output-format", "json", "--tools", "", "--json-schema", schema],
    { MAX_STRUCTURED_OUTPUT_RETRIES: String(ANSWER_ATTEMPTS) },
  );
  const read = readAnswer(answer.stdout);
  if (!read.ok) {
    fail(`answer: ${read.reason}`);
  }
  // Spec §6 item 7: output.json, read by later token steps as data only.
  const answerFile = join(outDir, "output.json");
  writeFileSync(answerFile, `${JSON.stringify(read.answer, null, 2)}\n`);
  output("answer-file", answerFile);
  summary(`answer: valid, written to ${answerFile}`);
  verify(read.answer, baseSha);
}

/** Spec §7 step 13 and §6 item 8: the work counts only as commits since `baseSha` (if required), on a clean tree, off protected paths. */
function verify(answer: unknown, baseSha: string): void {
  const changed = git("diff", "--name-only", "--no-renames", `${baseSha}..HEAD`)
    .split("\n")
    .filter((path) => path !== "");
  // COMMIT_REQUIRED=false (review): fix commits are optional.
  const commitRequired = process.env["COMMIT_REQUIRED"] !== "false";
  const head = git("rev-parse", "HEAD").trim();
  const problems = verifyWork(answer, baseSha, head, git("status", "--porcelain"), changed, { commitRequired });
  if (problems.length > 0) {
    fail(`verify: ${problems.join("; ")}`);
  }
  const commits = git("rev-list", "--count", baseSha + "..HEAD").trim();
  summary(`verify: ${commits} commit(s), clean tree`);
}

const command = process.argv[2];
switch (command) {
  case "inputs":
    await inputs();
    break;
  case "run":
    run();
    break;
  default:
    console.error(`usage: node agent-step.ts inputs|run (got '${command ?? ""}')`);
    process.exit(2);
}
