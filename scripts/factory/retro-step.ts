// Entry point of .github/workflows/factory-retro.yml (spec §5 "Retro", §7 step 24): one sub-command per workflow
// step. The decisions live in retro.ts, behind tests.
//
//   node scripts/factory/retro-step.ts claim     retro or skip the merged PR; output claimed. Needs GH_TOKEN,
//                                                BOT_LOGIN, FACTORY_TRUSTED_IDS, FACTORY_APP_BOT_ID
//   node scripts/factory/retro-step.ts inputs    the merged PR, its diff, its issue, reviews and trusted comments as
//                                                input files (RUNNER_TEMP/factory-input); outputs start-sha, branch (the
//                                                agent job creates it), runs (whose transcripts to download). Needs
//                                                GH_TOKEN, BOT_LOGIN, FACTORY_TRUSTED_IDS, GIT_BIN
//   node scripts/factory/retro-step.ts scope <base> <head>
//                                                commits <base>..<head> change only docs/standards.md and AGENTS.md,
//                                                else fail. Run right before the push, beside guard.ts paths. Needs GIT_BIN
//   node scripts/factory/retro-step.ts answer    re-checks output.json; output status (proposed|none). Needs ANSWER_FILE
//   node scripts/factory/retro-step.ts pr        opens the draft retro PR, output pr-number, labels it factory:retro, then
//                                                hands it to review (agent:review). Needs GH_TOKEN, ANSWER_FILE, BRANCH
//   node scripts/factory/retro-step.ts release   the result as a comment on the source PR. Needs GH_TOKEN, AGENT_RESULT,
//                                                JOB_STATUS; reads ANSWER_FILE, PR_NUMBER and PUSHED_BRANCH when set
//
// The sender check runs before these: scripts/factory/guard.ts sender (the sender of a merge is the person who
// merged). The PR number comes from the event; the rest from the API (spec §6 item 7), never from agent files.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentComments, trigger } from "./decisions.ts";
import { applyActions, createPullRequest, readComments, readIssueText, readTextHistory } from "./github.ts";
import { ensureLabel } from "./github-queue.ts";
import { readMergedPullRequest, readPullCommits, readReviews } from "./github-retro.ts";
import {
  outOfScope,
  parseRetroAnswer,
  planRetroClaim,
  planRetroRelease,
  RETRO_BRANCH_PREFIX,
  RETRO_LABEL,
  retroPullRequest,
  reviewsFile,
  transcriptRuns,
  type RetroAnswer,
  type RetroRun,
} from "./retro.ts";
import { linkedIssue, specFile } from "./review.ts";
import { client, commentsFile, env, fail, git, output, releaseStatus, runUrl, summary } from "./step.ts";

const event = JSON.parse(readFileSync(env("GITHUB_EVENT_PATH"), "utf8")) as {
  pull_request: { number: number };
  repository?: { default_branch: string };
};
const prNumber = event.pull_request.number;
const trustedIds = process.env["FACTORY_TRUSTED_IDS"] ?? "";

function currentRun(): RetroRun {
  return {
    // Unset reads as empty: nobody trusted, no PR is the App's; the claim skips.
    trustedIds,
    appBotId: process.env["FACTORY_APP_BOT_ID"] ?? "",
    botLogin: env("BOT_LOGIN"),
    runUrl: runUrl(),
  };
}

/** output.json, checked again (spec §6 item 7); fails the step when it does not pass. */
function readAnswer(): RetroAnswer {
  const parsed = parseRetroAnswer(JSON.parse(readFileSync(env("ANSWER_FILE"), "utf8")));
  if (!parsed.ok) {
    fail(`answer: output.json refused: ${parsed.reason}`);
  }
  return parsed.answer;
}

async function claim(): Promise<void> {
  const gh = client();
  const decision = planRetroClaim(await readMergedPullRequest(gh, prNumber), await readComments(gh, prNumber), currentRun());
  // Set before acting: a claim comment half-written still counts as this PR's retro.
  output("claimed", String(decision.outcome === "claim"));
  summary(`claim: ${decision.outcome}, ${decision.reason}`);
  await applyActions(gh, prNumber, decision.actions);
}

async function inputs(): Promise<void> {
  const gh = client();
  const inputDir = join(env("RUNNER_TEMP"), "factory-input");
  mkdirSync(inputDir, { recursive: true });
  const pr = await readMergedPullRequest(gh, prNumber);
  if (pr.mergeCommitSha === null) {
    fail(`inputs: #${prNumber} has no merge commit`);
  }
  const commits = await readPullCommits(gh, prNumber);
  writeFileSync(
    join(inputDir, "pr.md"),
    `# ${pr.title} (#${prNumber})\n\nMerged ${pr.mergedAt ?? "?"} as ${pr.mergeCommitSha.slice(0, 7)}.\n\n## Body\n\n${pr.body}\n\n` +
      `## Commits\n\n${commits.map((c) => `- ${c.sha} by ${c.author}: ${c.subject}`).join("\n")}\n`,
  );
  // As merged: the merge (or squash) commit against its first parent, the base before the merge.
  writeFileSync(join(inputDir, "pr.diff"), git("diff", `${pr.mergeCommitSha}^1`, pr.mergeCommitSha));

  // Spec §6 item 3: the issue's text only when trusted people wrote and edited it (review's rule).
  const issueNumber = linkedIssue(pr.body);
  const issue =
    issueNumber === undefined
      ? undefined
      : await (async () => {
          const history = await readTextHistory(gh, issueNumber, "");
          return {
            ...(await readIssueText(gh, issueNumber)),
            editorIds: history.edits.map((e) => e.editorId),
            historyComplete: history.complete,
          };
        })();
  writeFileSync(join(inputDir, "issue.md"), specFile(issueNumber, issue, trustedIds));

  const botLogin = env("BOT_LOGIN");
  writeFileSync(join(inputDir, "reviews.md"), reviewsFile(await readReviews(gh, prNumber), botLogin));
  const allComments = await readComments(gh, prNumber);
  const comments = agentComments(allComments);
  writeFileSync(join(inputDir, "comments.md"), commentsFile(comments));

  const runs = transcriptRuns(pr.headRef, allComments, botLogin);
  const branch = `${RETRO_BRANCH_PREFIX}${prNumber}-${env("GITHUB_RUN_ID")}`;
  output("start-sha", git("rev-parse", "HEAD").trim());
  output("branch", branch);
  output("runs", runs.join(" "));
  summary(`inputs: PR #${prNumber}, ${commits.length} commit(s), ${comments.length} trusted comment(s), transcripts of run(s) ${runs.join(", ") || "none"}, branch ${branch}`);
}

function scope(base: string, head: string): void {
  // --no-renames: a file moved is listed under its old path too.
  const changed = git("diff", "--name-only", "--no-renames", `${base}..${head}`)
    .split("\n")
    .filter((path) => path !== "");
  const outside = outOfScope(changed);
  if (outside.length > 0) {
    fail(`scope: push refused, a retro changes only docs/standards.md and AGENTS.md (spec §5 Retro): ${outside.join(", ")}`);
  }
  summary(`scope: ${changed.length} path(s) changed in ${base}..${head}, all standards or steering`);
}

async function openPullRequest(): Promise<void> {
  const gh = client();
  const answer = readAnswer();
  const base = event.repository?.default_branch ?? env("GITHUB_BASE_REF");
  const request = retroPullRequest(prNumber, answer.summary, base, env("BRANCH"), runUrl());
  const retroPr = await createPullRequest(gh, request);
  // Set before labelling: if a label fails, the release comment points at this PR.
  output("pr-number", String(retroPr));
  summary(`pr: opened draft #${retroPr} from ${request.head}`);
  // The retro label first, so the PR is never without it once review can start (retro never retros itself).
  await ensureLabel(gh, RETRO_LABEL, "Factory: a retro PR (never itself retro'd)");
  await applyActions(gh, retroPr, [
    { kind: "addLabel", label: RETRO_LABEL },
    { kind: "addLabel", label: trigger("review") },
  ]);
  summary(`pr: #${retroPr} labelled ${RETRO_LABEL} and handed to review (${trigger("review")})`);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

async function release(): Promise<void> {
  const status = releaseStatus();
  const answerFile = process.env["ANSWER_FILE"] ?? "";
  // Never throws on a missing or malformed answer: the result comment still goes on the source PR.
  const parsed = answerFile !== "" && existsSync(answerFile) ? parseRetroAnswer(parseJson(readFileSync(answerFile, "utf8"))) : undefined;
  const retroPr = Number(process.env["PR_NUMBER"] ?? "");
  const pushedBranch = process.env["PUSHED_BRANCH"] ?? "";
  const actions = planRetroRelease(status, runUrl(), {
    ...(parsed?.ok === true ? { answer: parsed.answer } : {}),
    ...(Number.isInteger(retroPr) && retroPr > 0 ? { prNumber: retroPr } : {}),
    ...(pushedBranch === "" ? {} : { pushedBranch }),
  });
  summary(`release: job ${status}, answer ${parsed?.ok === true ? parsed.answer.status : "none"}`);
  await applyActions(client(), prNumber, actions);
}

const command = process.argv[2];
switch (command) {
  case "claim":
    await claim();
    break;
  case "inputs":
    await inputs();
    break;
  case "scope": {
    const base = process.argv[3] ?? "";
    const head = process.argv[4] ?? "";
    if (base === "" || head === "") {
      console.error("usage: node scripts/factory/retro-step.ts scope <base> <head>");
      process.exit(2);
    }
    scope(base, head);
    break;
  }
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
    console.error(`usage: node scripts/factory/retro-step.ts claim|inputs|scope <base> <head>|answer|pr|release (got '${command ?? ""}')`);
    process.exit(2);
}
