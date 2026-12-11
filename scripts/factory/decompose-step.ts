// Entry point of .github/workflows/factory-decompose.yml (spec §5 "Decompose and queue", §7 step 23): one sub-command
// per workflow step. The decisions live in decisions.ts and decompose.ts, behind tests.
//
//   node scripts/factory/decompose-step.ts claim    claim, skip, refuse (outsider edit, or already split: spec:<n>
//                                                   children exist) or loop cap; output claimed. Needs GH_TOKEN,
//                                                   BOT_LOGIN, FACTORY_TRUSTED_IDS
//   node scripts/factory/decompose-step.ts inputs   the spec and its trusted comments as input files
//                                                   (RUNNER_TEMP/factory-input); output start-sha. Needs GH_TOKEN,
//                                                   BOT_LOGIN, GIT_BIN
//   node scripts/factory/decompose-step.ts apply    re-checks output.json; files the children in position order
//                                                   (labels spec:<n> and agent:queued) and lists them on the spec; or,
//                                                   on a blocked answer or a refused plan, files none. Output split
//                                                   (true|false). Needs GH_TOKEN, ANSWER_FILE
//   node scripts/factory/decompose-step.ts release  the spec comes off agent:in-progress if still on it. Needs
//                                                   GH_TOKEN, BOT_LOGIN, AGENT_RESULT, JOB_STATUS
//
// The sender check runs before these: scripts/factory/guard.ts sender. The spec number comes from the event, never
// from agent files (spec §6 item 7).

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentComments, trigger, type Run } from "./decisions.ts";
import {
  childIssue,
  parseDecomposeAnswer,
  planDecomposeClaim,
  planDecomposeRefusal,
  planDecomposeRelease,
  planSplit,
  QUEUED,
  specLabel,
  type ChildPlan,
  type FiledChild,
} from "./decompose.ts";
import { applyActions, createIssue, readComments, readIssue, readIssueText } from "./github.ts";
import { ensureLabel, listIssuesWithLabel } from "./github-queue.ts";
import { client, commentsFile, env, git, output, releaseStatus, runUrl, summary } from "./step.ts";

const event = JSON.parse(readFileSync(env("GITHUB_EVENT_PATH"), "utf8")) as { issue: { number: number } };
const specNumber = event.issue.number;

function currentRun(): Run {
  return {
    task: "implement-spec",
    // Unset reads as empty: nobody is trusted, so any edit after the label refuses the run.
    trustedIds: process.env["FACTORY_TRUSTED_IDS"] ?? "",
    botLogin: env("BOT_LOGIN"),
    runUrl: runUrl(),
  };
}

async function claim(): Promise<void> {
  const gh = client();
  const children = (await listIssuesWithLabel(gh, specLabel(specNumber))).map((issue) => issue.number);
  const decision = planDecomposeClaim(await readIssue(gh, specNumber, trigger("implement-spec")), children, currentRun());
  // Set before acting: if an action fails half-way, the release step still takes agent:in-progress off.
  output("claimed", String(decision.outcome === "claim"));
  summary(`claim: ${decision.outcome}, ${decision.reason}`);
  await applyActions(gh, specNumber, decision.actions);
}

async function inputs(): Promise<void> {
  const gh = client();
  const inputDir = join(env("RUNNER_TEMP"), "factory-input");
  mkdirSync(inputDir, { recursive: true });
  // Spec §6 item 3: the text the trusted label approved (claim refused any outsider edit after it), and comments by
  // people with write access without the factory's markers.
  const spec = await readIssueText(gh, specNumber);
  writeFileSync(join(inputDir, "spec.md"), `# ${spec.title} (#${specNumber})\n\n${spec.body}\n`);
  const comments = agentComments(await readComments(gh, specNumber), env("BOT_LOGIN"));
  writeFileSync(join(inputDir, "comments.md"), commentsFile(comments));
  output("start-sha", git("rev-parse", "HEAD").trim());
  summary(`inputs: spec #${specNumber}, ${comments.length} trusted comment(s)`);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Files the children one after another, so each one's `Depends on` names the numbers its earlier positions got. */
async function fileChildren(children: readonly ChildPlan[]): Promise<FiledChild[]> {
  const gh = client();
  await ensureLabel(gh, specLabel(specNumber), `Factory: an issue filed from spec #${specNumber}`);
  await ensureLabel(gh, QUEUED, "Factory: waiting for the queue to build it");
  return children.reduce<Promise<FiledChild[]>>(async (previous, child, index) => {
    const filed = await previous;
    // parseDecomposeAnswer allowed earlier positions only, so each is filed already.
    const dependsOn = child.depends_on.map((position) => {
      const earlier = filed[position - 1];
      if (earlier === undefined) {
        throw new Error(`child ${index + 1} depends on position ${position}, not filed yet`);
      }
      return earlier.number;
    });
    const issue = childIssue(specNumber, child, index + 1, children.length, dependsOn, runUrl());
    const number = await createIssue(gh, issue.title, issue.body, issue.labels);
    summary(`apply: filed #${number} (position ${index + 1})`);
    return [...filed, { number, title: issue.title, dependsOn }];
  }, Promise.resolve([]));
}

async function apply(): Promise<void> {
  const gh = client();
  const run = currentRun();
  const fileNone = async (reason: string): Promise<void> => {
    output("split", "false");
    summary(`apply: ${reason}`);
    await applyActions(gh, specNumber, planDecomposeRefusal(reason, run));
  };
  // Unreadable JSON reads as no answer: refused.
  const parsed = parseDecomposeAnswer(parseJson(readFileSync(env("ANSWER_FILE"), "utf8")));
  if (!parsed.ok) {
    await fileNone(`the agent's plan was refused: ${parsed.reason}`);
    return;
  }
  if (parsed.answer.status === "blocked") {
    await fileNone(`the agent answered blocked: ${parsed.answer.blocked_reason}`);
    return;
  }
  const filed = await fileChildren(parsed.answer.children);
  output("split", "true");
  await applyActions(gh, specNumber, planSplit(filed, run));
}

async function release(): Promise<void> {
  const gh = client();
  const status = releaseStatus();
  summary(`release: job ${status}`);
  const actions = planDecomposeRelease(status, currentRun(), (await readIssueText(gh, specNumber)).labels);
  await applyActions(gh, specNumber, actions);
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
    console.error(`usage: node scripts/factory/decompose-step.ts claim|inputs|apply|release (got '${command ?? ""}')`);
    process.exit(2);
}
