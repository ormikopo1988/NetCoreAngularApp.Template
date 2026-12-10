// The explore task's decisions (docs/factory/spec.md §5 "Explore", §7 step 21): pure functions, no I/O.
// scripts/factory/explore-step.ts reads GitHub and carries these out.

import {
  BLOCKED,
  gate,
  handToHuman,
  IN_PROGRESS,
  marker,
  NEEDS_A_HUMAN,
  planClaim,
  planRelease,
  trigger,
  type Action,
  type ClaimDecision,
  type IssueSnapshot,
  type JobStatus,
  type Run,
} from "./decisions.ts";
import { defuse } from "./implement.ts";

/** Spec §5 Explore, month 1: an easy call goes to `ready` (after the throttle opens: `agent:implement`). */
export const READY = "ready";

export const CATEGORIES = ["easy", "needs-human", "not-a-bug", "duplicate"] as const;
export type Category = (typeof CATEGORIES)[number];

/** One issue's entry in the answer scripts/factory/schemas/explore.schema.json describes. */
export interface ExploreItem {
  number: number;
  category: Category;
  duplicate_of?: number;
  findings: string;
}

/** What the API says now about an issue an answer names as `duplicate_of` (spec §6 item 7: not the agent's word). */
export interface DuplicateTarget {
  number: number;
  /** The issue's id, which the close request takes (`duplicate_issue_id`), not its number. */
  id: number;
  open: boolean;
  isPullRequest: boolean;
  /** Written by someone in FACTORY_TRUSTED_IDS. */
  trustedAuthor: boolean;
}

/** explore.schema.json's maxLength for findings. */
export const MAX_FINDINGS = 4000;

/**
 * The actions for each issue of the batch, in batch order. A refused plan (`ok: false`) sorts none of them: each
 * comes off agent:in-progress onto agent:blocked with the reason.
 */
export type ExplorePlan =
  | { ok: true; issues: { number: number; actions: Action[] }[] }
  | { ok: false; reason: string; issues: { number: number; actions: Action[] }[] };

const HEADLINES: Record<Category, string> = {
  easy: "easy, ready to build",
  "needs-human": "needs a human decision",
  "not-a-bug": "not a bug, the claims do not hold",
  duplicate: "duplicate",
};

/**
 * Spec §5 Explore outputs: plan (the agent's answer), validate (here), apply (explore-step.ts). Validation is all or
 * nothing: one bad entry refuses the whole plan, so a run never applies half of an answer it could not trust.
 * `answer` is output.json as read (spec §6 item 7: checked again here, with the schema's limits); `batch` the issues
 * the run claimed; `targets` the API's word on every `duplicate_of` the answer names.
 */
export function planExplore(
  answer: unknown,
  batch: readonly number[],
  targets: readonly DuplicateTarget[],
  run: Run,
): ExplorePlan {
  const checked = checkPlan(answer, batch, targets);
  if (!checked.ok) {
    const list = batch.map((n) => `#${n}`).join(", ");
    const body = `${marker(run.task, "blocked")}\nFactory explore refused the agent's plan for this batch (${list}) and applied none of it: ${checked.reason}. Re-apply ${trigger(run.task)} to retry. ${run.runUrl}`;
    return {
      ok: false,
      reason: checked.reason,
      issues: batch.map((number) => ({
        number,
        actions: [
          { kind: "removeLabel", label: IN_PROGRESS },
          { kind: "addLabel", label: BLOCKED },
          { kind: "comment", body },
        ],
      })),
    };
  }
  return {
    ok: true,
    issues: checked.items.map((item) => ({
      number: item.number,
      actions: [{ kind: "comment", body: findingsComment(item, run) }, ...moves(item, targets)],
    })),
  };
}

/**
 * The entries the schema allows, one per batch issue, in batch order; or the first problem. `duplicate_of` names
 * an older open issue (spec §3: closed against the oldest) that a trusted person wrote or the owner's label put in
 * this batch, and that this plan does not close itself.
 */
function checkPlan(
  answer: unknown,
  batch: readonly number[],
  targets: readonly DuplicateTarget[],
): { ok: true; items: ExploreItem[] } | { ok: false; reason: string } {
  const refuse = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
  if (!isRecord(answer) || Object.keys(answer).some((key) => key !== "issues") || !Array.isArray(answer["issues"])) {
    return refuse("the answer is not an object with only an issues list");
  }
  const entries: unknown[] = answer["issues"];
  const bad = entries.findIndex((entry) => !isItem(entry));
  if (bad !== -1) {
    return refuse(`entry ${bad + 1} is not a valid issue entry`);
  }
  const items = entries as ExploreItem[];
  const numbers = items.map((item) => item.number);
  const twice = numbers.find((n, i) => numbers.indexOf(n) !== i);
  const outside = numbers.find((n) => !batch.includes(n));
  const missing = batch.find((n) => !numbers.includes(n));
  const batchList = batch.map((n) => `#${n}`).join(", ");
  const problem =
    (twice !== undefined ? `#${twice} is in the plan more than once` : undefined) ??
    (outside !== undefined ? `#${outside} is not in the batch (${batchList})` : undefined) ??
    (missing !== undefined ? `#${missing} is missing from the plan` : undefined);
  if (problem !== undefined) {
    return refuse(problem);
  }
  const ordered = batch.map((n) => items.find((item) => item.number === n) as ExploreItem);
  const duplicateProblem = ordered.map((item) => duplicateCheck(item, ordered, targets)).find((p) => p !== undefined);
  return duplicateProblem === undefined ? { ok: true, items: ordered } : refuse(duplicateProblem);
}

function duplicateCheck(item: ExploreItem, plan: readonly ExploreItem[], targets: readonly DuplicateTarget[]): string | undefined {
  const of = item.duplicate_of;
  if (item.category !== "duplicate") {
    return of === undefined ? undefined : `#${item.number} names duplicate_of but is not a duplicate`;
  }
  if (of === undefined) {
    return `#${item.number} is a duplicate of no issue`;
  }
  const what = `#${item.number} is a duplicate of #${of}, which`;
  const target = targets.find((t) => t.number === of);
  const inPlan = plan.find((other) => other.number === of);
  if (of >= item.number) {
    return `${what} is not older`;
  }
  if (target === undefined) {
    return `${what} does not exist`;
  }
  if (target.isPullRequest) {
    return `${what} is a pull request`;
  }
  if (!target.open) {
    return `${what} is closed`;
  }
  if (inPlan?.category === "duplicate") {
    return `${what} this plan closes as a duplicate of #${inPlan.duplicate_of ?? 0}`;
  }
  return inPlan === undefined && !target.trustedAuthor ? `${what} no trusted person wrote and which is not in the batch` : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isIssueNumber = (value: unknown): boolean => Number.isInteger(value) && (value as number) >= 1;

/** One entry as explore.schema.json allows it. */
function isItem(entry: unknown): boolean {
  if (!isRecord(entry)) {
    return false;
  }
  const findings = entry["findings"];
  return (
    Object.keys(entry).every((key) => ["number", "category", "duplicate_of", "findings"].includes(key)) &&
    isIssueNumber(entry["number"]) &&
    (CATEGORIES as readonly unknown[]).includes(entry["category"]) &&
    (entry["duplicate_of"] === undefined || isIssueNumber(entry["duplicate_of"])) &&
    typeof findings === "string" &&
    findings.trim() !== "" &&
    findings.length <= MAX_FINDINGS
  );
}

/** Spec §5 Explore "Labels moved". A re-run's sort replaces the earlier run's: never both ready and needs-a-human, neither on a closed duplicate. */
function moves(item: ExploreItem, targets: readonly DuplicateTarget[]): Action[] {
  const release: Action = { kind: "removeLabel", label: IN_PROGRESS };
  switch (item.category) {
    case "easy":
      return [release, { kind: "removeLabel", label: NEEDS_A_HUMAN }, { kind: "addLabel", label: READY }];
    case "needs-human":
    case "not-a-bug":
      return [release, { kind: "removeLabel", label: READY }, { kind: "addLabel", label: NEEDS_A_HUMAN }];
    case "duplicate": {
      const target = targets.find((t) => t.number === item.duplicate_of) as DuplicateTarget;
      return [
        release,
        { kind: "removeLabel", label: READY },
        { kind: "removeLabel", label: NEEDS_A_HUMAN },
        { kind: "closeAsDuplicate", duplicateIssueId: target.id },
      ];
    }
  }
}

/**
 * Marked as findings, the one App comment implement reads (decisions.ts agentComments; spec §5 Explore outputs);
 * never counts as a run. A duplicate's names the issue it duplicates first.
 */
function findingsComment(item: ExploreItem, run: Run): string {
  const duplicate = item.category === "duplicate" ? `Duplicate of #${item.duplicate_of ?? 0}\n\n` : "";
  return `${marker(run.task, "findings")}\n${duplicate}Factory explore findings: ${HEADLINES[item.category]}.\n\n${defuse(item.findings.trim())}\n\nFactory explore run: ${run.runUrl}`;
}

/** Issues one run claims at most: explore.schema.json's maxItems. The rest keep agent:explore for the next run. */
export const MAX_BATCH = 10;

/**
 * Spec §5 Explore "No double work": one run takes every open issue labelled agent:explore, oldest first, each
 * claimed (and capped) as its own run. `candidates` are those issues as read now.
 */
export function planExploreBatch(
  candidates: readonly { number: number; snapshot: IssueSnapshot }[],
  run: Run,
): { number: number; decision: ClaimDecision }[] {
  const sorted = [...candidates].sort((a, b) => a.number - b.number);
  return sorted.reduce<{ number: number; decision: ClaimDecision }[]>((done, { number, snapshot }) => {
    const decision = planExploreClaim(snapshot, run);
    const full = decision.outcome === "claim" && done.filter((d) => d.decision.outcome === "claim").length >= MAX_BATCH;
    return [
      ...done,
      { number, decision: full ? { outcome: "skip", reason: `the batch is full (${MAX_BATCH} issues)`, actions: [] } : decision },
    ];
  }, []);
}

/**
 * planClaim, plus spec §6 item 2: the run's event proves only its own label's sender, so each issue's latest
 * agent:explore label must have been applied by a trusted person; otherwise it goes to a human.
 */
function planExploreClaim(issue: IssueSnapshot, run: Run): ClaimDecision {
  const decision = planClaim(issue, run);
  if (decision.outcome === "skip" || decision.outcome === "refuse") {
    return decision;
  }
  const by = issue.labeledBy ?? null;
  if (by !== null && gate(by, run.trustedIds).go) {
    return decision;
  }
  const who = by === null ? "an unknown user" : `user ${by}`;
  const label = trigger(run.task);
  return {
    outcome: "refuse",
    reason: `${label} applied by ${who}, who is not trusted`,
    actions: [
      ...handToHuman(issue, run),
      {
        kind: "comment",
        body: `${marker(run.task, "refused")}\nFactory explore refused: ${label} was applied by ${who}, who is not trusted. A trusted person reads the text and re-applies ${label} to run: ${run.runUrl}`,
      },
    ],
  };
}

/** The issue numbers the answer names as `duplicate_of`, once each: the token step reads them from the API. */
export function duplicateTargets(answer: unknown): number[] {
  const entries = isRecord(answer) && Array.isArray(answer["issues"]) ? (answer["issues"] as unknown[]) : [];
  const numbers = entries.flatMap((entry) =>
    isRecord(entry) && isIssueNumber(entry["duplicate_of"]) ? [entry["duplicate_of"] as number] : [],
  );
  return [...new Set(numbers)];
}

/**
 * Spec §5: the release, per batch issue, with its labels as read now. One the plan already sorted (or refused) is
 * off agent:in-progress and stays as it is; one still claimed after a failure ends agent:blocked.
 */
export function planExploreRelease(status: JobStatus, run: Run, labels: readonly string[]): Action[] {
  return labels.includes(IN_PROGRESS) ? planRelease(status, run) : [];
}

/** A candidate's body in open-issues.md is cut here: enough to judge a duplicate. */
const CANDIDATE_BODY = 3000;

/**
 * open-issues.md: an index of every duplicate candidate first, then their text. The index comes first because an
 * agent may read only the top of a long file (seen #37: `head -100` missed the duplicate at line 234).
 */
export function candidatesFile(issues: readonly { number: number; title: string; body: string }[]): string {
  if (issues.length === 0) {
    return "No other open issues.\n";
  }
  const cut = (body: string): string =>
    body.length <= CANDIDATE_BODY ? body : `${body.slice(0, CANDIDATE_BODY)}\n\n(cut at ${CANDIDATE_BODY} characters)`;
  const index = [
    `# Duplicate candidates: ${issues.length} open issues trusted people wrote, oldest first`,
    "",
    ...issues.map((issue) => `- #${issue.number} ${issue.title}`),
  ].join("\n");
  const bodies = issues.map((issue) => `# ${issue.title} (#${issue.number})\n\n${cut(issue.body)}\n`);
  return [index + "\n", ...bodies].join("\n---\n\n");
}
