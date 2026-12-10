// Entry point of .github/workflows/factory-explore.yml (spec §5 "Explore", §7 step 21): one sub-command per
// workflow step. The decisions live in decisions.ts and explore.ts, behind tests.
//
//   node scripts/factory/explore-step.ts claim    claims every open agent:explore issue (oldest first, MAX_BATCH at
//                                                 most), refusing outsider edits and labels, capping at 2 runs each;
//                                                 outputs claimed (true|false) and issues (the batch, `4,9`).
//                                                 Needs GH_TOKEN, BOT_LOGIN, FACTORY_TRUSTED_IDS
//   node scripts/factory/explore-step.ts inputs   the batch's issues with their trusted comments, and the other open
//                                                 issues trusted people wrote (duplicate candidates), as input files
//                                                 (RUNNER_TEMP/factory-input); output start-sha. Needs GH_TOKEN,
//                                                 BOT_LOGIN, FACTORY_TRUSTED_IDS, ISSUES, GIT_BIN
//   node scripts/factory/explore-step.ts apply    validates the agent's plan (output.json) against the batch and the
//                                                 API, then applies all of it, or refuses all of it. Needs GH_TOKEN,
//                                                 BOT_LOGIN, FACTORY_TRUSTED_IDS, ISSUES, ANSWER_FILE
//   node scripts/factory/explore-step.ts release  every batch issue still on agent:in-progress comes off it. Needs
//                                                 GH_TOKEN, BOT_LOGIN, ISSUES, AGENT_RESULT, JOB_STATUS
//
// The sender check runs before these: scripts/factory/guard.ts sender. The batch comes from the claim job's
// output, never from agent files (spec §6 item 7).

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentComments, gate, trigger, type Run } from "./decisions.ts";
import { duplicateTargets, planExplore, planExploreBatch, planExploreRelease, type DuplicateTarget } from "./explore.ts";
import { applyActions, findIssueText, listOpenIssues, readComments, readIssue, readIssueText } from "./github.ts";
import { client, commentsFile, env, git, output, releaseStatus, runUrl, summary } from "./step.ts";

/** A candidate's body in open-issues.md is cut here: enough to judge a duplicate. */
const CANDIDATE_BODY = 3000;

function currentRun(): Run {
  return {
    task: "explore",
    // Unset reads as empty: nobody is trusted, so every claim is refused.
    trustedIds: process.env["FACTORY_TRUSTED_IDS"] ?? "",
    botLogin: env("BOT_LOGIN"),
    runUrl: runUrl(),
  };
}

/** ISSUES, the claim job's output: issue numbers, comma-separated. */
function batch(): number[] {
  const numbers = (process.env["ISSUES"] ?? "")
    .split(",")
    .filter((n) => n.trim() !== "")
    .map(Number);
  if (numbers.some((n) => !Number.isInteger(n) || n < 1)) {
    throw new Error(`ISSUES '${process.env["ISSUES"] ?? ""}' is not a list of issue numbers`);
  }
  return numbers;
}

async function claim(): Promise<void> {
  const gh = client();
  const run = currentRun();
  const labelled = (await listOpenIssues(gh)).filter((issue) => issue.labels.includes(trigger("explore")));
  const candidates = await Promise.all(
    labelled.map(async (issue) => ({ number: issue.number, snapshot: await readIssue(gh, issue.number, trigger("explore")) })),
  );
  const decisions = planExploreBatch(candidates, run);
  const claimed = decisions.filter((d) => d.decision.outcome === "claim").map((d) => d.number);
  // Set before acting: if an action fails half-way, the release step still takes agent:in-progress off.
  output("claimed", String(claimed.length > 0));
  output("issues", claimed.join(","));
  for (const { number, decision } of decisions) {
    summary(`claim #${number}: ${decision.outcome}, ${decision.reason}`);
    await applyActions(gh, number, decision.actions);
  }
}

async function inputs(): Promise<void> {
  const gh = client();
  const botLogin = env("BOT_LOGIN");
  const trustedIds = process.env["FACTORY_TRUSTED_IDS"] ?? "";
  const numbers = batch();
  const inputDir = join(env("RUNNER_TEMP"), "factory-input");
  mkdirSync(inputDir, { recursive: true });
  // Spec §6 item 3: each issue's text as its trusted label approved it (claim refused outsider edits after it);
  // comments by people with write access, and the App's earlier findings, without the factory's markers.
  const sections = await Promise.all(
    numbers.map(async (number) => {
      const issue = await readIssueText(gh, number);
      const comments = agentComments(await readComments(gh, number), botLogin);
      return `# ${issue.title} (#${number})\n\n${issue.body}\n\n## Comments on #${number}\n\n${commentsFile(comments)}`;
    }),
  );
  writeFileSync(join(inputDir, "issues.md"), sections.join("\n---\n\n"));
  // Duplicate candidates: only text a trusted person wrote reaches the agent (spec §6 item 3).
  const others = (await listOpenIssues(gh)).filter((issue) => !numbers.includes(issue.number) && gate(issue.authorId, trustedIds).go);
  writeFileSync(
    join(inputDir, "open-issues.md"),
    others.length === 0
      ? "No other open issues.\n"
      : others.map((issue) => `# ${issue.title} (#${issue.number})\n\n${cut(issue.body)}\n`).join("\n---\n\n"),
  );
  output("start-sha", git("rev-parse", "HEAD").trim());
  summary(`inputs: issues ${numbers.map((n) => `#${n}`).join(", ")}, ${others.length} other open issue(s) as duplicate candidates`);
}

function cut(body: string): string {
  return body.length <= CANDIDATE_BODY ? body : `${body.slice(0, CANDIDATE_BODY)}\n\n(cut at ${CANDIDATE_BODY} characters)`;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

async function apply(): Promise<void> {
  const gh = client();
  const run = currentRun();
  // Unreadable JSON reads as no answer: planExplore refuses it whole.
  const answer = parseJson(readFileSync(env("ANSWER_FILE"), "utf8"));
  // Spec §6 item 7: what each duplicate_of names, from the API now, not from the agent.
  const targets = await Promise.all(
    duplicateTargets(answer).map(async (number): Promise<DuplicateTarget[]> => {
      const issue = await findIssueText(gh, number);
      return issue === undefined
        ? []
        : [
            {
              number,
              id: issue.id,
              open: issue.open,
              isPullRequest: issue.isPullRequest,
              trustedAuthor: gate(issue.authorId, run.trustedIds).go,
            },
          ];
    }),
  );
  const plan = planExplore(answer, batch(), targets.flat(), run);
  summary(plan.ok ? "apply: plan valid" : `apply: plan refused whole, ${plan.reason}`);
  for (const issue of plan.issues) {
    await applyActions(gh, issue.number, issue.actions);
    summary(`apply #${issue.number}: ${issue.actions.map((a) => a.kind).join(", ")}`);
  }
}

async function release(): Promise<void> {
  const gh = client();
  const status = releaseStatus();
  summary(`release: job ${status}`);
  for (const number of batch()) {
    const actions = planExploreRelease(status, currentRun(), (await readIssueText(gh, number)).labels);
    await applyActions(gh, number, actions);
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
  case "apply":
    await apply();
    break;
  case "release":
    await release();
    break;
  default:
    console.error(`usage: node scripts/factory/explore-step.ts claim|inputs|apply|release (got '${command ?? ""}')`);
    process.exit(2);
}
