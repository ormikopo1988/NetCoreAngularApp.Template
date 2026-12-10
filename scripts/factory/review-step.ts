// Entry point of .github/workflows/factory-review.yml (spec §5 "Review (in-repo PRs)", §7 step 15): one sub-command
// per workflow step. The decisions live in decisions.ts and review.ts, behind tests.
//
//   node scripts/factory/review-step.ts claim    claim, skip, refuse (outsider edit) or loop cap; outputs claimed,
//                                                head-ref, base-ref. Needs GH_TOKEN, BOT_LOGIN, FACTORY_TRUSTED_IDS
//   node scripts/factory/review-step.ts inputs   input files for the agent (diff, base standards, linked issue,
//                                                trusted comments) in RUNNER_TEMP/factory-input, the answer schema in
//                                                RUNNER_TEMP/factory-review.schema.json; outputs start-sha, base-sha. Needs GH_TOKEN, FACTORY_TRUSTED_IDS, BASE_REF, GIT_BIN
//   node scripts/factory/review-step.ts post     re-checks output.json, posts the verdict as a COMMENT review with
//                                                inline comments, then marks the PR ready. Needs GH_TOKEN, BASE_SHA,
//                                                START_SHA, HEAD_SHA (the agent's last commit, or START_SHA),
//                                                ANSWER_FILE, GIT_BIN; MUTATION_RESULT (`needs.mutation.result`) and
//                                                MUTATION_FILE (mutation-step.ts's summary) add the Mutation section
//   node scripts/factory/review-step.ts release  release the claim. Needs GH_TOKEN, BOT_LOGIN, AGENT_RESULT, JOB_STATUS
//
// The sender check runs before these: scripts/factory/guard.ts sender. The PR number comes from the event; branch
// and base from the API (spec §6 item 7), never from agent files.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentComments, planClaim, planRelease, trigger, type Run } from "./decisions.ts";
import {
  applyActions,
  markReadyForReview,
  postReview,
  readComments,
  readIssue,
  readIssueText,
  readPullRequest,
  readTextHistory,
} from "./github.ts";
import { parseMutationSummary, type MutationResult } from "./mutation.ts";
import { linkedIssue, parseReviewAnswer, planReview, reviewSchema, specFile, standardsRules } from "./review.ts";
import { client, commentsFile, env, fail, git, output, releaseStatus, runUrl, summary } from "./step.ts";

const event = JSON.parse(readFileSync(env("GITHUB_EVENT_PATH"), "utf8")) as { pull_request: { number: number } };
const prNumber = event.pull_request.number;
const trustedIds = process.env["FACTORY_TRUSTED_IDS"] ?? "";

function currentRun(): Run {
  return {
    task: "review",
    // Unset reads as empty: nobody is trusted, so any edit after the label refuses the run.
    trustedIds,
    botLogin: env("BOT_LOGIN"),
    runUrl: runUrl(),
  };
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
function prDiff(base: string, head: string): string {
  return git("diff", `${base}...${head}`);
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
  writeFileSync(join(inputDir, "pr.diff"), prDiff(baseSha, "HEAD"));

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
    commentsFile(comments),
  );

  // Outside the input folder: the agent step reads it before the agent starts.
  const schemaFile = join(env("RUNNER_TEMP"), "factory-review.schema.json");
  writeFileSync(schemaFile, `${JSON.stringify(reviewSchema(rules), null, 2)}\n`);
  output("start-sha", git("rev-parse", "HEAD").trim());
  output("base-sha", baseSha);
  const specLabel = spec.startsWith("No spec") ? spec.trim() : `#${issueNumber}`;
  summary(`inputs: PR #${prNumber}, ${rules.length} standards rules, spec: ${specLabel}, ${comments.length} trusted comment(s)`);
}

/**
 * Spec §4 Mutation on the diff (#35): the mutation job's summary, checked as data, or why there is none. It must be
 * about the commit the agent started from, the one the claim job read.
 */
function mutationResult(startSha: string): MutationResult {
  const result = process.env["MUTATION_RESULT"] ?? "";
  const file = process.env["MUTATION_FILE"] ?? "";
  if (result !== "success") {
    return { missing: `the mutation job ended ${result === "" ? "without a result" : result}` };
  }
  if (file === "" || !existsSync(file)) {
    return { missing: "the mutation job left no summary" };
  }
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return { missing: "the mutation summary is not JSON" };
  }
  const parsed = parseMutationSummary(value);
  if (!parsed.ok) {
    return { missing: `the mutation summary was refused: ${parsed.reason}` };
  }
  if (parsed.summary.head !== startSha) {
    return { missing: `the mutation job ran on ${parsed.summary.head.slice(0, 7)}, not on the reviewed start ${startSha.slice(0, 7)}` };
  }
  return { summary: parsed.summary };
}

async function post(): Promise<void> {
  const gh = client();
  const baseSha = env("BASE_SHA");
  const parsed = parseReviewAnswer(JSON.parse(readFileSync(env("ANSWER_FILE"), "utf8")), baseRules(baseSha).rules);
  if (!parsed.ok) {
    fail(`post: output.json refused: ${parsed.reason}`);
  }
  const startSha = env("START_SHA");
  // #88: the agent's commits are a fetched ref (guard.ts bundle), not this job's work tree.
  const headSha = env("HEAD_SHA");
  const review = planReview(parsed.answer, prDiff(baseSha, headSha), {
    headSha,
    runUrl: runUrl(),
    fixCommits: git("log", "--oneline", "--no-decorate", `${startSha}..${headSha}`)
      .split("\n")
      .filter((line) => line !== ""),
    mutation: mutationResult(startSha),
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
  summary(`post: verdict ${parsed.answer.verdict}, ${parsed.answer.findings.length} finding(s), ${review.comments.length} inline comment(s)`);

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
    const status = releaseStatus();
    summary(`release: job ${status}`);
    await applyActions(client(), prNumber, planRelease(status, currentRun()));
    break;
  }
  default:
    console.error(`usage: node scripts/factory/review-step.ts claim|inputs|post|release (got '${command ?? ""}')`);
    process.exit(2);
}
