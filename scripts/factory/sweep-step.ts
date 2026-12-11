// Entry point of .github/workflows/factory-sweep.yml (spec §6 item 11, §7 step 18): one sub-command per workflow
// step. The decisions live in sweep.ts, behind tests.
//
//   node scripts/factory/sweep-step.ts claims   clears agent:in-progress claims older than 90 min whose run is not
//                                               running. Needs GH_TOKEN, BOT_LOGIN
//   node scripts/factory/sweep-step.ts alarm    opens or comments on the one factory:alarm issue for factory runs
//                                               that failed in the last 48 h (each reported once) and watched crons
//                                               silent for 24 h. Needs GH_TOKEN, BOT_LOGIN
//
// The trigger check runs before these: scripts/factory/guard.ts sender (a schedule run goes; a dispatch needs a
// trusted sender).

import { readdirSync, readFileSync } from "node:fs";
import { IN_PROGRESS } from "./decisions.ts";
import {
  applyActions,
  createIssue,
  lastScheduledRunAt,
  listIssues,
  listLabelled,
  listRunsSince,
  listWorkflows,
  readComments,
  readRunStatus,
  readTextHistory,
  type GitHubClient,
} from "./github.ts";
import { client, env, runUrl, summary } from "./step.ts";
import {
  ALARM_LABEL,
  ALARM_LOOKBACK_HOURS,
  isFactoryWorkflow,
  lastClaim,
  planAlarm,
  planStuckClaim,
  scheduledWorkflows,
  type AlarmIssue,
  type CronFacts,
} from "./sweep.ts";

const SELF = ".github/workflows/factory-sweep.yml";

async function claims(): Promise<void> {
  const gh = client();
  const botLogin = env("BOT_LOGIN");
  const numbers = await listLabelled(gh, IN_PROGRESS);
  summary(`claims: ${numbers.length} open issue(s) or PR(s) hold ${IN_PROGRESS}`);
  // One after another: a handful at most, and the summary reads in order.
  for (const number of numbers) {
    const { labeledAt } = await readTextHistory(gh, number, IN_PROGRESS);
    const claim = lastClaim(await readComments(gh, number), botLogin);
    const runStatus = claim === undefined ? undefined : await readRunStatus(gh, claim.runId);
    const decision = planStuckClaim({ number, claimedAt: labeledAt, claim, runStatus }, new Date(), runUrl());
    summary(`claims: #${number} ${decision.stuck ? "cleared" : "kept"}, ${decision.reason}`);
    await applyActions(gh, number, decision.actions);
  }
}

/**
 * The open alarm issues, however long quiet (so a second is never opened beside one), and every alarm issue updated
 * within the lookback (whose comments name the runs already reported).
 */
async function alarmIssues(gh: GitHubClient, since: string): Promise<AlarmIssue[]> {
  const open = await listIssues(gh, ALARM_LABEL, { state: "open" });
  const recent = await listIssues(gh, ALARM_LABEL, { state: "all", since });
  const issues = [...open, ...recent.filter((issue) => !open.some((o) => o.number === issue.number))];
  return Promise.all(
    issues.map(async (issue) => ({
      number: issue.number,
      author: issue.author,
      open: issue.open,
      texts: [{ author: issue.author, body: issue.body }, ...(await readComments(gh, issue.number))],
    })),
  );
}

async function alarm(): Promise<void> {
  const gh = client();
  const now = new Date();
  const since = new Date(now.getTime() - ALARM_LOOKBACK_HOURS * 3_600_000).toISOString();
  const workflows = await listWorkflows(gh);
  const factory = workflows.filter((w) => isFactoryWorkflow(w.path));
  const runs = (await Promise.all(factory.map(async (w) => listRunsSince(gh, w.path, since)))).flat();
  // The checkout is the default branch, whose files are the ones that run on schedule.
  const files = readdirSync(".github/workflows").map((name) => ({
    path: `.github/workflows/${name}`,
    text: readFileSync(`.github/workflows/${name}`, "utf8"),
  }));
  const crons: CronFacts[] = await Promise.all(
    scheduledWorkflows(files, SELF).map(async (path) => ({
      path,
      state: workflows.find((w) => w.path === path)?.state ?? "not registered",
      lastScheduledRunAt: await lastScheduledRunAt(gh, path),
    })),
  );
  const plan = planAlarm({
    runs,
    crons,
    alarmIssues: await alarmIssues(gh, since),
    botLogin: env("BOT_LOGIN"),
    now,
    sweepRunUrl: runUrl(),
  });
  summary(`alarm: ${runs.length} factory run(s) since ${since}, ${crons.length} watched cron(s); ${plan.kind}`);
  if (plan.kind === "open") {
    summary(`alarm: opened #${await createIssue(gh, plan.title, plan.body, [plan.label])}`);
  } else if (plan.kind === "comment") {
    await applyActions(gh, plan.issueNumber, [{ kind: "comment", body: plan.body }]);
    summary(`alarm: commented on #${plan.issueNumber}`);
  }
}

const command = process.argv[2];
switch (command) {
  case "claims":
    await claims();
    break;
  case "alarm":
    await alarm();
    break;
  default:
    console.error(`usage: node scripts/factory/sweep-step.ts claims|alarm (got '${command ?? ""}')`);
    process.exit(2);
}
