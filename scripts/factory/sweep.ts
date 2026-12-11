// The sweep's decisions (docs/factory/spec.md §6 item 11, §7 step 18): pure functions, no I/O.
// scripts/factory/sweep-step.ts reads GitHub and carries these out; .github/workflows/factory-sweep.yml runs it daily.

import { BLOCKED, IN_PROGRESS, marker, trigger, type Action, type Task } from "./decisions.ts";

/** Spec §6 item 11: a claim this old with no running run is stuck. Above implement's and explore's 85 min of job timeouts. */
export const CLAIM_TIMEOUT_MINUTES = 90;

/** Opens the sweep's own comments; never counts as a run (decisions.ts earlierRuns) and never reaches an agent. */
export const SWEEP_MARKER = "<!-- factory:sweep -->";

/** The tasks that claim with agent:in-progress, as their claim comments' markers name them (the queue claims a child as implement). */
const CLAIMING_TASKS: readonly Task[] = ["implement", "review", "explore", "implement-spec"];

export interface ClaimingRun {
  task: Task;
  runId: number;
}

/**
 * The run behind the latest claim: the App's last plain-marked status comment (decisions.ts planClaim posts one per
 * claim, with the run's URL). Comments by anyone else, or with the App's other markers, are not claims.
 */
export function lastClaim(comments: readonly { author: string; body: string }[], botLogin: string): ClaimingRun | undefined {
  const claims = comments.flatMap((c) => {
    const task = CLAIMING_TASKS.find((t) => c.body.includes(marker(t)));
    const runId = /\/actions\/runs\/(\d+)/.exec(c.body)?.[1];
    return c.author === botLogin && task !== undefined && runId !== undefined ? [{ task, runId: Number(runId) }] : [];
  });
  return claims.at(-1);
}

/** An open issue or PR holding agent:in-progress, as the sweep reads it. */
export interface ClaimFacts {
  number: number;
  /** When agent:in-progress was last applied (ISO 8601); undefined when no label event was found. */
  claimedAt: string | undefined;
  /** From lastClaim(); undefined when the App never claimed it. */
  claim: ClaimingRun | undefined;
  /** That run's `status` from the API; undefined when there is no such run. */
  runStatus: string | undefined;
}

export interface StuckClaimDecision {
  stuck: boolean;
  reason: string;
  actions: Action[];
}

/**
 * Spec §6 item 11: clear agent:in-progress older than CLAIM_TIMEOUT_MINUTES whose run is not running (it ended
 * without releasing: a cancelled or crashed release). Cleared like a failed release: agent:blocked, and a comment
 * saying how to retry. A run in any status but `completed` counts as running.
 */
export function planStuckClaim(claim: ClaimFacts, now: Date, sweepRunUrl: string): StuckClaimDecision {
  const age = claim.claimedAt === undefined ? undefined : Math.floor((now.getTime() - Date.parse(claim.claimedAt)) / 60_000);
  if (age !== undefined && age <= CLAIM_TIMEOUT_MINUTES) {
    return { stuck: false, reason: `claimed ${age} min ago, under ${CLAIM_TIMEOUT_MINUTES}`, actions: [] };
  }
  if (claim.runStatus !== undefined && claim.runStatus !== "completed") {
    return { stuck: false, reason: `run ${claim.claim?.runId ?? "?"} is ${claim.runStatus}`, actions: [] };
  }
  const since = age === undefined ? "at an unknown time (no label event found)" : `${age} min ago`;
  const run =
    claim.claim === undefined
      ? "no claiming run found"
      : `its run ${runLink(sweepRunUrl, claim.claim.runId)} is ${claim.runStatus ?? "gone"}`;
  const retry = claim.claim === undefined ? "the trigger label" : trigger(claim.claim.task);
  return {
    stuck: true,
    reason: `claimed ${since}, ${run}`,
    actions: [
      { kind: "removeLabel", label: IN_PROGRESS },
      { kind: "addLabel", label: BLOCKED },
      {
        kind: "comment",
        body: `${SWEEP_MARKER}\nFactory sweep cleared ${IN_PROGRESS}: claimed ${since}, ${run}, and no release came. Re-apply ${retry} to retry. ${sweepRunUrl}`,
      },
    ],
  };
}

/** A run's URL in this repository, built from the sweep's own run URL (same server and repository). */
function runLink(sweepRunUrl: string, runId: number): string {
  return sweepRunUrl.replace(/\/actions\/runs\/\d+$/, `/actions/runs/${runId}`);
}

export const ALARM_LABEL = "factory:alarm";
export const ALARM_TITLE = "Factory alarm";
/** Opens the alarm issue's body and each alarm comment. */
export const ALARM_MARKER = "<!-- factory:alarm -->";
/** How far back the sweep reads runs: two days, so a late or skipped daily sweep misses nothing. */
export const ALARM_LOOKBACK_HOURS = 48;
/** Spec §6 item 11: a watched cron silent this long raises the alarm. */
export const CRON_SILENCE_HOURS = 24;

const FACTORY_WORKFLOW = /^\.github\/workflows\/factory-[^/]+\.yml$/;

/** A factory workflow file: the ones whose failures raise the alarm. */
export const isFactoryWorkflow = (path: string): boolean => FACTORY_WORKFLOW.test(path);
/** Run conclusions that count as a failed factory workflow; cancelled and skipped do not. */
const FAILED_CONCLUSIONS = new Set(["failure", "timed_out", "startup_failure"]);

/** A completed or running workflow run, as the API lists it. */
export interface WorkflowRun {
  id: number;
  /** The workflow's name. */
  workflow: string;
  path: string;
  conclusion: string | null;
  htmlUrl: string;
}

/** A watched cron workflow (scheduledWorkflows) as the API reports it. */
export interface CronFacts {
  path: string;
  /** The workflow's `state`: `active`, or `disabled_inactivity`, `disabled_manually`, ... */
  state: string;
  /** created_at of its latest schedule-event run; undefined when it never ran on schedule. */
  lastScheduledRunAt: string | undefined;
}

/** An issue labelled factory:alarm, updated within the lookback (open or closed), with its body and comments. */
export interface AlarmIssue {
  number: number;
  author: string;
  open: boolean;
  /** The body (as the issue author's text) and every comment. */
  texts: { author: string; body: string }[];
}

export interface AlarmInput {
  /** Runs created within ALARM_LOOKBACK_HOURS, any workflow. */
  runs: readonly WorkflowRun[];
  crons: readonly CronFacts[];
  alarmIssues: readonly AlarmIssue[];
  botLogin: string;
  now: Date;
  sweepRunUrl: string;
}

export type AlarmPlan =
  | { kind: "none" }
  | { kind: "open"; title: string; body: string; label: string }
  | { kind: "comment"; issueNumber: number; body: string };

/**
 * Spec §6 item 11: one factory:alarm issue, opened by the App, gets a comment when a factory workflow failed or a
 * watched cron went silent. A failed run is reported once: any run the App already named on an alarm issue updated
 * within the lookback (a report of a run in the lookback cannot sit on an issue last updated before it) is skipped.
 * Only the App's own issues and comments count, so nobody else can open, silence or redirect the alarm. A silent
 * cron is not deduplicated: it is named again each day until it runs, as a reminder.
 */
export function planAlarm(input: AlarmInput): AlarmPlan {
  const own = input.alarmIssues.filter((issue) => issue.author === input.botLogin);
  const reported = new Set(
    own.flatMap((issue) =>
      issue.texts
        .filter((text) => text.author === input.botLogin)
        .flatMap((text) => [...text.body.matchAll(/\/actions\/runs\/(\d+)/g)].map((match) => Number(match[1]))),
    ),
  );
  const failures = input.runs.filter(
    (run) => isFactoryWorkflow(run.path) && FAILED_CONCLUSIONS.has(run.conclusion ?? "") && !reported.has(run.id),
  );
  const silent = input.crons.flatMap((cron) => {
    const problem = cronProblem(cron, input.now);
    return problem === undefined ? [] : [`- \`${cron.path}\`: ${problem}`];
  });
  if (failures.length === 0 && silent.length === 0) {
    return { kind: "none" };
  }
  const sections = [
    ...(failures.length === 0
      ? []
      : ["Failed factory runs:", ...failures.map((run) => `- ${run.workflow}: ${run.conclusion ?? ""}, ${run.htmlUrl}`)]),
    ...(silent.length === 0 ? [] : [`Cron workflows silent for ${CRON_SILENCE_HOURS} h or more:`, ...silent]),
  ];
  const body = `${ALARM_MARKER}\nFactory sweep found:\n\n${sections.join("\n")}\n\nSweep run: ${input.sweepRunUrl}`;
  const open = own.filter((issue) => issue.open).sort((a, b) => a.number - b.number)[0];
  return open === undefined
    ? { kind: "open", title: ALARM_TITLE, body, label: ALARM_LABEL }
    : { kind: "comment", issueNumber: open.number, body };
}

function cronProblem(cron: CronFacts, now: Date): string | undefined {
  if (cron.state !== "active") {
    return `workflow state ${cron.state}`;
  }
  if (cron.lastScheduledRunAt === undefined) {
    return "never ran on schedule";
  }
  const hours = (now.getTime() - Date.parse(cron.lastScheduledRunAt)) / 3_600_000;
  return hours > CRON_SILENCE_HOURS ? `last scheduled run ${cron.lastScheduledRunAt}` : undefined;
}

/**
 * The cron workflows the sweep watches: factory workflow files with a `schedule:` trigger (the queue, spec §5),
 * except the sweep's own file, which cannot report its own silence (GitHub's email on schedule disable does).
 */
export function scheduledWorkflows(files: readonly { path: string; text: string }[], selfPath: string): string[] {
  return files
    .filter((file) => file.path !== selfPath && isFactoryWorkflow(file.path) && /^ {2}schedule:\s*$/m.test(file.text))
    .map((file) => file.path);
}
