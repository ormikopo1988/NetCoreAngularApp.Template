// Entry point of .github/workflows/factory-review.yml (spec §5 "Review (in-repo PRs)", §7 step 15): one sub-command
// per workflow step. The decisions live in decisions.ts and review.ts, behind tests.
//
//   node scripts/factory/review-step.ts claim    claim, skip, refuse (outsider edit) or loop cap; outputs claimed,
//                                                head-ref, base-ref. Needs GH_TOKEN, BOT_LOGIN, FACTORY_TRUSTED_IDS
//   node scripts/factory/review-step.ts inputs   input files for the agent (diff, base standards, linked issue,
//                                                trusted comments) and the answer schema; outputs input-dir,
//                                                schema-file, start-sha, base-sha. Needs GH_TOKEN, FACTORY_TRUSTED_IDS, BASE_REF, GIT_BIN
//   node scripts/factory/review-step.ts post     re-checks output.json, posts the verdict as a COMMENT review with
//                                                inline comments, then marks the PR ready. Needs GH_TOKEN, BASE_SHA,
//                                                START_SHA, ANSWER_FILE, GIT_BIN
//   node scripts/factory/review-step.ts release  release the claim. Needs GH_TOKEN, BOT_LOGIN, JOB_STATUS
//
// The sender check runs before these: scripts/factory/guard.ts sender. The PR number comes from the event; branch
// and base from the API (spec §6 item 7), never from agent files.

import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentComments, JOB_STATUSES, planClaim, planRelease, trigger, type JobStatus, type Run } from "./decisions.ts";
import {
  applyActions,
  markReadyForReview,
  postReview,
  readComments,
  readIssue,
  readIssueText,
  readPullRequest,
  readTextHistory,
  type GitHubClient,
} from "./github.ts";
import { linkedIssue, parseReviewAnswer, planReview, reviewSchema, specFile, standardsRules } from "./review.ts";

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
  // Absolute path (GIT_BIN): no lookup through PATH, which the agent shared.
  const result = spawnSync(env("GIT_BIN"), args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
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

const event = JSON.parse(readFileSync(env("GITHUB_EVENT_PATH"), "utf8")) as { pull_request: { number: number } };
const prNumber = event.pull_request.number;
const trustedIds = process.env["FACTORY_TRUSTED_IDS"] ?? "";

function client(): GitHubClient {
  return {
    apiUrl: env("GITHUB_API_URL"),
    graphqlUrl: env("GITHUB_GRAPHQL_URL"),
    repo: env("GITHUB_REPOSITORY"),
    token: env("GH_TOKEN"),
  };
}

function currentRun(): Run {
  return {
    task: "review",
    // Unset reads as empty: nobody is trusted, so any edit after the label refuses the run.
    trustedIds,
    botLogin: env("BOT_LOGIN"),
    runUrl: currentRunUrl(),
  };
}

function currentRunUrl(): string {
  return `${env("GITHUB_SERVER_URL")}/${env("GITHUB_REPOSITORY")}/actions/runs/${env("GITHUB_RUN_ID")}`;
}

/**
 * The base's standards: the PR under review cannot loosen the rules it is judged by. `base` is a commit SHA read
 * before the agent ran (inputs), so refs the agent could rewrite in .git play no part after it (spec §6 item 7).
 */
function baseRules(base: string): { standards: string; rules: string[] } {
  const standards = git("show", `${base}:docs/standards.md`);
  return { standards, rules: standardsRules(standards) };
}

/** Three-dot diff against the base, as GitHub shows the PR. */
function prDiff(base: string): string {
  return git("diff", `${base}...HEAD`);
}

async function claim(): Promise<void> {
  const gh = client();
  const run = currentRun();
  const pr = await readPullRequest(gh, prNumber);
  // Spec §5: in-repo heads only (the job's `if` says so too); fork PRs get the no-tools design (step 22).
  if (pr.headRepo !== gh.repo) {
    fail(`claim: refused, the head of #${prNumber} is in ${pr.headRepo || "a deleted fork"}, not ${gh.repo}`);
  }
  const decision = planClaim(await readIssue(gh, prNumber, trigger(run.task)), run);
  // Set before acting: if an action fails half-way, the release step still takes agent:in-progress off.
  output("claimed", String(decision.outcome === "claim"));
  output("head-ref", pr.headRef);
  output("base-ref", pr.baseRef);
  summary(`claim: ${decision.outcome}, ${decision.reason}`);
  await applyActions(gh, prNumber, decision.actions);
}

/** The linked issue's editors and whether all were read (specFile). */
function linkedHistory(history: Awaited<ReturnType<typeof readTextHistory>>): { editorIds: (number | null)[]; historyComplete: boolean } {
  return { editorIds: history.edits.map((e) => e.editorId), historyComplete: history.complete };
}

async function inputs(): Promise<void> {
  const gh = client();
  const inputDir = join(env("RUNNER_TEMP"), "factory-input");
  mkdirSync(inputDir, { recursive: true });
  const baseSha = git("rev-parse", "--verify", `origin/${env("BASE_REF")}^{commit}`).trim();
  const { standards, rules } = baseRules(baseSha);
  writeFileSync(join(inputDir, "standards.md"), standards);
  writeFileSync(join(inputDir, "pr.diff"), prDiff(baseSha));

  const pr = await readPullRequest(gh, prNumber);
  const issueNumber = linkedIssue(pr.body);
  const issue =
    issueNumber === undefined
      ? undefined
      : {
          ...(await readIssueText(gh, issueNumber)),
          // No trigger label on the linked issue: only its editors matter (specFile).
          ...linkedHistory(await readTextHistory(gh, issueNumber, "")),
        };
  const spec = specFile(issueNumber, issue, trustedIds);
  writeFileSync(join(inputDir, "issue.md"), spec);

  // Spec §6 item 3: comments only from people with write access, without the factory's markers.
  const comments = agentComments(await readComments(gh, prNumber));
  writeFileSync(
    join(inputDir, "comments.md"),
    comments.length === 0 ? "No comments.\n" : comments.map((c) => `## Comment by @${c.author}\n\n${c.body}\n`).join("\n"),
  );

  // Outside the input folder: the agent step reads it before the agent starts.
  const schemaFile = join(env("RUNNER_TEMP"), "factory-review.schema.json");
  writeFileSync(schemaFile, `${JSON.stringify(reviewSchema(rules), null, 2)}\n`);
  output("input-dir", inputDir);
  output("schema-file", schemaFile);
  output("start-sha", git("rev-parse", "HEAD").trim());
  output("base-sha", baseSha);
  summary(
    `inputs: PR #${prNumber}, ${rules.length} standards rules, spec: ${spec.startsWith("No spec") ? spec.trim() : `#${issueNumber}`}, ${comments.length} trusted comment(s)`,
  );
}

async function post(): Promise<void> {
  const gh = client();
  const baseSha = env("BASE_SHA");
  const parsed = parseReviewAnswer(JSON.parse(readFileSync(env("ANSWER_FILE"), "utf8")), baseRules(baseSha).rules);
  if (!parsed.ok) {
    fail(`post: output.json refused: ${parsed.reason}`);
  }
  const startSha = env("START_SHA");
  const review = planReview(parsed.answer, prDiff(baseSha), {
    headSha: git("rev-parse", "HEAD").trim(),
    runUrl: currentRunUrl(),
    fixCommits: git("log", "--oneline", "--no-decorate", `${startSha}..HEAD`)
      .split("\n")
      .filter((line) => line !== ""),
  });
  let response = await postReview(gh, prNumber, review);
  if (response.status === 422 && review.comments.length > 0) {
    // GitHub refused a line it does not show in the diff; every finding is in the body already.
    summary(`post: inline comments refused (${await response.text()}); posting the verdict without them`);
    response = await postReview(gh, prNumber, { ...review, comments: [] });
  }
  if (!response.ok) {
    fail(`post: review refused: HTTP ${response.status} ${await response.text()}`);
  }
  summary(`post: verdict ${parsed.answer.verdict}, ${parsed.answer.findings.length} finding(s), ${review.comments.length} inline`);

  // Spec §5: ready only after a valid verdict is posted.
  const pr = await readPullRequest(gh, prNumber);
  if (pr.draft) {
    await markReadyForReview(gh, pr.nodeId);
    summary(`post: #${prNumber} marked ready for review`);
  }
}

const command = process.argv[2];
switch (command) {
  case "claim":
    await claim();
    break;
  case "inputs":
    await inputs();
    break;
  case "post":
    await post();
    break;
  case "release": {
    const status = jobStatus();
    summary(`release: job ${status}`);
    await applyActions(client(), prNumber, planRelease(status, currentRun()));
    break;
  }
  default:
    console.error(`usage: node scripts/factory/review-step.ts claim|inputs|post|release (got '${command ?? ""}')`);
    process.exit(2);
}
