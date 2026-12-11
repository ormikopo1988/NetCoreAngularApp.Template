// Entry point of .github/workflows/factory-implement.yml (spec §5 "Implement", §7 step 16): one sub-command per
// workflow step. The decisions live in decisions.ts and implement.ts, behind tests.
//
//   node scripts/factory/implement-step.ts claim    claim, skip, refuse (outsider edit) or loop cap; output claimed.
//                                                   Needs GH_TOKEN, BOT_LOGIN, FACTORY_TRUSTED_IDS
//   node scripts/factory/implement-step.ts inputs   the issue, its trusted comments and explore's findings as input files
//                                                   (RUNNER_TEMP/factory-input); outputs start-sha, branch (the agent job
//                                                   creates it), title. Needs GH_TOKEN, BOT_LOGIN, GIT_BIN
//   node scripts/factory/implement-step.ts answer   re-checks output.json; output status (done|blocked). Needs ANSWER_FILE
//   node scripts/factory/implement-step.ts pr       opens the draft PR (Closes #n), output pr-number, then hands it to
//                                                   review (label agent:review). Needs GH_TOKEN, ANSWER_FILE, BRANCH, ISSUE_TITLE
//   node scripts/factory/implement-step.ts release  release the claim. Needs GH_TOKEN, BOT_LOGIN, AGENT_RESULT, JOB_STATUS; reads
//                                                   ANSWER_FILE, PR_NUMBER and RETRY_LABEL when set
//
// The sender check runs before these: scripts/factory/guard.ts sender. Issue number, base and branch come from the
// event and the run id (spec §6 item 7), never from agent files. The queue (factory-queue.yml) runs inputs, answer,
// pr and release on the child it claimed (queue-step.ts claim): ISSUE_NUMBER and BASE_BRANCH name it.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentComments, planClaim, trigger, type Run } from "./decisions.ts";
import { applyActions, createPullRequest, readComments, readIssue, readIssueText } from "./github.ts";
import { parseImplementAnswer, planImplementRelease, pullRequest, type ImplementAnswer } from "./implement.ts";
import { client, commentsFile, env, fail, git, output, releaseStatus, runUrl, summary } from "./step.ts";

const event = JSON.parse(readFileSync(env("GITHUB_EVENT_PATH"), "utf8")) as {
  issue?: { number: number };
  repository?: { default_branch: string };
};
// The queue (factory-queue.yml) builds a child its claim job chose: ISSUE_NUMBER and BASE_BRANCH come from that
// job's outputs and the run's own ref, never from agent files (spec §6 item 7). Unset: the labelled issue's event.
const optional = (name: string): string | undefined => (process.env[name] === "" ? undefined : process.env[name]);
const issueNumber = Number(optional("ISSUE_NUMBER") ?? event.issue?.number);
if (!Number.isInteger(issueNumber) || issueNumber < 1) {
  throw new Error(`no issue: ISSUE_NUMBER '${process.env["ISSUE_NUMBER"] ?? ""}' and the event names none`);
}
const baseBranch = optional("BASE_BRANCH") ?? event.repository?.default_branch ?? env("GITHUB_REF_NAME");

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
  // Spec §6 item 3: comments only from people with write access, without the factory's markers; and the App's
  // own unmarked comments, explore's findings (spec §5 Implement inputs).
  const comments = agentComments(await readComments(gh, issueNumber), env("BOT_LOGIN"));
  writeFileSync(
    join(inputDir, "comments.md"),
    commentsFile(comments),
  );
  // Spec §5 outputs: a branch per run, so a retry never reuses an earlier run's commits. The agent job creates it
  // on its own checkout of start-sha; the push names it (#88).
  const branch = `agent/issue-${issueNumber}-${env("GITHUB_RUN_ID")}`;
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
    baseBranch,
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
  const status = releaseStatus();
  const answerFile = process.env["ANSWER_FILE"] ?? "";
  // Never throws: a missing or malformed answer must not stop the claim coming off.
  const parsed = answerFile !== "" && existsSync(answerFile) ? parseImplementAnswer(parseJson(readFileSync(answerFile, "utf8"))) : undefined;
  const prNumber = Number(process.env["PR_NUMBER"] ?? "");
  // The queue sets RETRY_LABEL (agent:queued), so a failed child is retried through the queue and counted.
  const actions = planImplementRelease(
    status,
    currentRun(),
    {
      ...(parsed?.ok === true ? { answer: parsed.answer } : {}),
      ...(Number.isInteger(prNumber) && prNumber > 0 ? { prNumber } : {}),
    },
    optional("RETRY_LABEL") ?? trigger("implement"),
  );
  const answer = parsed?.ok === true ? parsed.answer.status : "none";
  summary(`release: job ${status}, answer ${answer}`);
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
