// Entry point of .github/workflows/factory-queue.yml (spec §5 "Decompose and queue", §7 step 23). The decisions
// live in queue.ts, behind tests; the build itself runs implement-step.ts inputs, answer, pr and release on the child
// claimed here (ISSUE_NUMBER).
//
//   node scripts/factory/queue-step.ts claim   yields while an implement run holds an issue (spec §5 throttle). Else
//                                              reads every open spec labelled agent:implement-spec and its spec:<n>
//                                              children; ends specs (chain cap, drained, done, refused), parks
//                                              untrusted or capped children, and claims at most one frontier child
//                                              (agent:queued off, agent:in-progress on, chain:<n> up). Outputs claimed
//                                              (true|false), issue (the child) and spec. Needs GH_TOKEN, BOT_LOGIN,
//                                              FACTORY_TRUSTED_IDS, FACTORY_APP_BOT_ID
//
// The sender check runs before it: scripts/factory/guard.ts sender (a schedule run goes; spec §6 item 2: each spec's
// own trigger label is judged here instead).

import { IN_PROGRESS, marker } from "./decisions.ts";
import { QUEUED, specLabel } from "./decompose.ts";
import { applyActions, readComments, readIssue, readTextHistory, type GitHubClient } from "./github.ts";
import { ensureLabel } from "./github-labels.ts";
import { listIssuesWithLabel } from "./github-queue.ts";
import { chainLabel, planQueue, SPEC_TRIGGER, type ChildFacts, type QueueRun, type SpecFacts } from "./queue.ts";
import { client, env, inOrder, output, runUrl, summary } from "./step.ts";
import { lastClaim } from "./sweep.ts";

function currentRun(): QueueRun {
  const botId = Number(process.env["FACTORY_APP_BOT_ID"] ?? "");
  return {
    // Unset reads as empty: nobody is trusted, so every spec is refused.
    trustedIds: process.env["FACTORY_TRUSTED_IDS"] ?? "",
    botLogin: env("BOT_LOGIN"),
    botId: Number.isInteger(botId) && botId > 0 ? botId : undefined,
    runUrl: runUrl(),
  };
}

/**
 * A spec's children; an open queued one with the history of its agent:queued label (spec §6 items 2 and 4) and its
 * implement runs so far (the App's claim comments: implement's loop cap).
 */
async function readChildren(gh: GitHubClient, spec: number, botLogin: string): Promise<ChildFacts[]> {
  const children = await listIssuesWithLabel(gh, specLabel(spec));
  return Promise.all(
    children.map(async (child) => {
      if (!child.open || !child.labels.includes(QUEUED)) {
        return child;
      }
      const { labeledAt, labeledBy, edits } = await readTextHistory(gh, child.number, QUEUED);
      const runs = (await readComments(gh, child.number)).filter((c) => c.author === botLogin && c.body.includes(marker("implement")));
      return { ...child, history: { labeledAt, labeledBy, edits }, implementRuns: runs.length };
    }),
  );
}

/** An open issue an implement run holds now (agent:in-progress, the App's last claim on it implement's), if any. */
async function implementRunning(gh: GitHubClient, botLogin: string): Promise<number | undefined> {
  const claimed = (await listIssuesWithLabel(gh, IN_PROGRESS)).filter((issue) => issue.open);
  const tasks = await Promise.all(
    claimed.map(async (issue) => ({ number: issue.number, task: lastClaim(await readComments(gh, issue.number), botLogin)?.task })),
  );
  return tasks.find((t) => t.task === "implement")?.number;
}

async function claim(): Promise<void> {
  const gh = client();
  const run = currentRun();
  const specs = (await listIssuesWithLabel(gh, SPEC_TRIGGER)).filter((issue) => issue.open);
  // Nothing to read further with no spec, or while an implement run holds an issue (planQueue yields).
  const running = specs.length === 0 ? undefined : await implementRunning(gh, run.botLogin);
  const facts: SpecFacts[] =
    running !== undefined
      ? []
      : await Promise.all(
          specs.map(async (spec) => ({
            number: spec.number,
            snapshot: await readIssue(gh, spec.number, SPEC_TRIGGER),
            children: await readChildren(gh, spec.number, run.botLogin),
          })),
        );
  const plan = planQueue(facts, run, running);
  // Set before acting: if an action fails half-way, the release step still takes agent:in-progress off the child.
  output("claimed", String(plan.build !== undefined));
  output("issue", String(plan.build?.child ?? ""));
  output("spec", String(plan.build?.spec ?? ""));
  summary(`claim: ${specs.length} spec(s) labelled ${SPEC_TRIGGER}`);
  plan.notes.forEach((note) => summary(`claim: ${note}`));
  if (plan.build !== undefined) {
    summary(`claim: building #${plan.build.child} of spec #${plan.build.spec}, chain ${plan.build.chain}`);
    await ensureLabel(gh, chainLabel(plan.build.chain), "Factory: the queue's build count for this spec");
  }
  await inOrder(plan.issues, async (issue) => {
    await applyActions(gh, issue.number, issue.actions);
    summary(`claim #${issue.number}: ${issue.actions.map((a) => a.kind).join(", ")}`);
  });
}

const command = process.argv[2];
switch (command) {
  case "claim":
    await claim();
    break;
  default:
    console.error(`usage: node scripts/factory/queue-step.ts claim (got '${command ?? ""}')`);
    process.exit(2);
}
