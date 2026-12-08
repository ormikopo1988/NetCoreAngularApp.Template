// Entry point of .github/workflows/factory-implement.yml (spec §5 "Implement", §7 step 16): one sub-command per
// workflow step. The decisions live in decisions.ts and implement.ts, behind tests.
//
//   node scripts/factory/implement-step.ts claim    claim, skip, refuse (outsider edit) or loop cap; output claimed.
//                                                   Needs GH_TOKEN, BOT_LOGIN, FACTORY_TRUSTED_IDS
//   node scripts/factory/implement-step.ts inputs   the issue and its trusted comments as input files; switches to the
//                                                   run's branch; outputs input-dir, start-sha, branch, title. Needs GH_TOKEN, GIT_BIN
//   node scripts/factory/implement-step.ts answer   re-checks output.json; output status (done|blocked). Needs ANSWER_FILE
//   node scripts/factory/implement-step.ts pr       opens the draft PR (Closes #n), output pr-number, then hands it to
//                                                   review (label agent:review). Needs GH_TOKEN, ANSWER_FILE, BRANCH, ISSUE_TITLE
//   node scripts/factory/implement-step.ts release  release the claim. Needs GH_TOKEN, BOT_LOGIN, JOB_STATUS; reads
//                                                   ANSWER_FILE and PR_NUMBER when set
//
// The sender check runs before these: scripts/factory/guard.ts sender. Issue number, base and branch come from the
// event and the run id (spec §6 item 7), never from agent files.

import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentComments, JOB_STATUSES, planClaim, trigger, type JobStatus, type Run } from "./decisions.ts";
import { applyActions, createPullRequest, readComments, readIssue, readIssueText, type GitHubClient } from "./github.ts";
import { parseImplementAnswer, planImplementRelease, pullRequest, type ImplementAnswer } from "./implement.ts";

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
  // Absolute path (GIT_BIN): no lookup through PATH, which the agent shares.
  const result = spawnSync(env("GIT_BIN"), args, { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  }
  return result.stdout;
}

function jobStatus(): JobStatus {
  const value = env("JOB_STATUS");
  const status = JOB_STATUSES.find((s) => s === value);
  if (status === undefined) {
    throw new Error(`JOB_STATUS '${value}' is not one of ${JOB_STATUSES.join(", ")}`);
  }
  return status;
}

const event = JSON.parse(readFileSync(env("GITHUB_EVENT_PATH"), "utf8")) as {
  issue: { number: number };
  repository: { default_branch: string };
};
const issueNumber = event.issue.number;

function client(): GitHubClient {
  return {
    apiUrl: env("GITHUB_API_URL"),
    graphqlUrl: env("GITHUB_GRAPHQL_URL"),
    repo: env("GITHUB_REPOSITORY"),
    token: env("GH_TOKEN"),
  };
}

function runUrl(): string {
  return `${env("GITHUB_SERVER_URL")}/${env("GITHUB_REPOSITORY")}/actions/runs/${env("GITHUB_RUN_ID")}`;
}

function currentRun(): Run {
  return {
    task: "implement",
    // Unset reads as empty: nobody is trusted, so any edit after the label refuses the run.
    trustedIds: process.env["FACTORY_TRUSTED_IDS"] ?? "",
    botLogin: env("BOT_LOGIN"),
    runUrl: runUrl(),
  };
}

/** output.json, checked again (spec §6 item 7); fails the step when it does not pass. */
function readAnswer(): ImplementAnswer {
  const parsed = parseImplementAnswer(JSON.parse(readFileSync(env("ANSWER_FILE"), "utf8")));
  if (!parsed.ok) {
    fail(`answer: output.json refused: ${parsed.reason}`);
  }
  return parsed.answer;
}

async function claim(): Promise<void> {
  const gh = client();
  const decision = planClaim(await readIssue(gh, issueNumber, trigger("implement")), currentRun());
  // Set before acting: if an action fails half-way, the release step still takes agent:in-progress off.
  output("claimed", String(decision.outcome === "claim"));
  summary(`claim: ${decision.outcome}, ${decision.reason}`);
  await applyActions(gh, issueNumber, decision.actions);
}

async function inputs(): Promise<void> {
  const gh = client();
  const inputDir = join(env("RUNNER_TEMP"), "factory-input");
  mkdirSync(inputDir, { recursive: true });
  // Spec §6 item 3: the text the trusted label approved (claim refused any outsider edit after it).
  const issue = await readIssueText(gh, issueNumber);
  writeFileSync(join(inputDir, "issue.md"), `# ${issue.title} (#${issueNumber})\n\n${issue.body}\n`);
  // Spec §6 item 3: comments only from people with write access, without the factory's markers.
  const comments = agentComments(await readComments(gh, issueNumber));
  writeFileSync(
    join(inputDir, "comments.md"),
    comments.length === 0 ? "No comments.\n" : comments.map((c) => `## Comment by @${c.author}\n\n${c.body}\n`).join("\n"),
  );
  // Spec §5 outputs: a branch per run, so a retry never reuses an earlier run's commits.
  const branch = `agent/issue-${issueNumber}-${env("GITHUB_RUN_ID")}`;
  git("switch", "--create", branch);
  output("input-dir", inputDir);
  output("start-sha", git("rev-parse", "HEAD").trim());
  output("branch", branch);
  // The title as read now, right after claim's edit check: the PR step uses it, not a later read (spec §6 item 4).
  output("title", issue.title.replaceAll(/[\r\n]+/g, " "));
  summary(`inputs: issue #${issueNumber}, ${comments.length} trusted comment(s), branch ${branch}`);
}

async function openPullRequest(): Promise<void> {
  const gh = client();
  const answer = readAnswer();
  const request = pullRequest(
    { number: issueNumber, title: env("ISSUE_TITLE") },
    answer.summary,
    event.repository.default_branch,
    env("BRANCH"),
    runUrl(),
  );
  const prNumber = await createPullRequest(gh, request);
  // Set before the hand-off: if labelling fails, the release comment points at this PR.
  output("pr-number", String(prNumber));
  summary(`pr: opened draft #${prNumber} from ${request.head}`);
  // Spec §5: the hand-off is a label applied by the App (guard.ts sender lets its bot start review on its own PR).
  await applyActions(gh, prNumber, [{ kind: "addLabel", label: trigger("review") }]);
  summary(`pr: #${prNumber} handed to review (${trigger("review")})`);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

async function release(): Promise<void> {
  const status = jobStatus();
  const answerFile = process.env["ANSWER_FILE"] ?? "";
  // Never throws: a missing or malformed answer must not stop the claim coming off.
  const parsed = answerFile !== "" && existsSync(answerFile) ? parseImplementAnswer(parseJson(readFileSync(answerFile, "utf8"))) : undefined;
  const prNumber = Number(process.env["PR_NUMBER"] ?? "");
  const actions = planImplementRelease(status, currentRun(), {
    ...(parsed?.ok === true ? { answer: parsed.answer } : {}),
    ...(Number.isInteger(prNumber) && prNumber > 0 ? { prNumber } : {}),
  });
  summary(`release: job ${status}${parsed?.ok === true ? `, answer ${parsed.answer.status}` : ""}`);
  await applyActions(client(), issueNumber, actions);
}

const command = process.argv[2];
switch (command) {
  case "claim":
    await claim();
    break;
  case "inputs":
    await inputs();
    break;
  case "answer": {
    const answer = readAnswer();
    output("status", answer.status);
    summary(`answer: ${answer.status}`);
    break;
  }
  case "pr":
    await openPullRequest();
    break;
  case "release":
    await release();
    break;
  default:
    console.error(`usage: node scripts/factory/implement-step.ts claim|inputs|answer|pr|release (got '${command ?? ""}')`);
    process.exit(2);
}
