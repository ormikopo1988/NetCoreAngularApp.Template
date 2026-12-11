// The decompose task's decisions (docs/factory/spec.md §5 "Decompose and queue", §7 step 23): pure functions, no I/O.
// scripts/factory/decompose-step.ts reads GitHub and carries these out; the queue (queue.ts) builds what it files.

import {
  BLOCKED,
  IN_PROGRESS,
  marker,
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

/** Spec §5: a spec is split into this many issues at most (decompose.schema.json's maxItems). */
export const MAX_CHILDREN = 12;
/** On each child while it waits for the queue (spec §5 labels moved: `agent:queued` → `agent:in-progress` → none). */
export const QUEUED = "agent:queued";
/** On each child of spec #n: what the queue lists and what refuses a second split. */
export const specLabel = (spec: number): string => `spec:${spec}`;

/** One child as decompose.schema.json describes it; `depends_on` holds earlier positions (1-based). */
export interface ChildPlan {
  title: string;
  body: string;
  depends_on: number[];
  shape: string;
}

export type DecomposeAnswer = { status: "split"; children: ChildPlan[] } | { status: "blocked"; blocked_reason: string };

/** decompose.schema.json's limits. */
const MAX_TITLE = 200;
const MAX_BODY = 6000;
const MAX_SHAPE = 120;
const MAX_REASON = 2000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isLine = (value: unknown, max: number): boolean =>
  typeof value === "string" && value.trim() !== "" && value.length <= max && !/[\r\n]/.test(value);
const isText = (value: unknown, max: number): boolean => typeof value === "string" && value.trim() !== "" && value.length <= max;

function isChild(value: unknown): boolean {
  return (
    isRecord(value) &&
    Object.keys(value).every((key) => ["title", "body", "depends_on", "shape"].includes(key)) &&
    isLine(value["title"], MAX_TITLE) &&
    isText(value["body"], MAX_BODY) &&
    isLine(value["shape"], MAX_SHAPE) &&
    Array.isArray(value["depends_on"]) &&
    value["depends_on"].every((d) => Number.isInteger(d))
  );
}

/** The first dependency problem: each points at an earlier position, once (so the graph has no cycle). */
function dependencyProblem(children: readonly ChildPlan[]): string | undefined {
  return children
    .map((child, index) => {
      const position = index + 1;
      const late = child.depends_on.find((d) => d < 1 || d >= position);
      const twice = child.depends_on.find((d, i) => child.depends_on.indexOf(d) !== i);
      return (
        (late === undefined ? undefined : `child ${position} depends on ${late}, not an earlier position`) ??
        (twice === undefined ? undefined : `child ${position} depends on ${twice} twice`)
      );
    })
    .find((problem) => problem !== undefined);
}

export type ParsedDecompose = { ok: true; answer: DecomposeAnswer } | { ok: false; reason: string };

/** Spec §6 item 7: the token steps read output.json as data, so they check it again, with the schema's limits. */
export function parseDecomposeAnswer(value: unknown): ParsedDecompose {
  const refuse = (reason: string): ParsedDecompose => ({ ok: false, reason });
  if (!isRecord(value)) {
    return refuse("the answer is not an object");
  }
  const extra = Object.keys(value).find((key) => !["status", "children", "blocked_reason"].includes(key));
  if (extra !== undefined) {
    return refuse(`unexpected key ${extra}`);
  }
  if (value["status"] === "blocked") {
    if (value["children"] !== undefined) {
      return refuse("a blocked answer has no children");
    }
    return isText(value["blocked_reason"], MAX_REASON)
      ? { ok: true, answer: value as unknown as DecomposeAnswer }
      : refuse("a blocked answer needs a blocked_reason");
  }
  if (value["status"] !== "split") {
    return refuse("status is not split or blocked");
  }
  const children = value["children"];
  if (!Array.isArray(children) || children.length < 1 || children.length > MAX_CHILDREN) {
    return refuse(`a split has 1 to ${MAX_CHILDREN} children`);
  }
  const bad = children.findIndex((child) => !isChild(child));
  if (bad !== -1) {
    return refuse(`child ${bad + 1} is not a valid child`);
  }
  const problem = dependencyProblem(children as ChildPlan[]);
  return problem === undefined ? { ok: true, answer: value as unknown as DecomposeAnswer } : refuse(problem);
}

/**
 * Spec §5 "No double work": decompose refuses when spec:<n> children exist (a spec is split once), and moves no
 * label then: the queue keeps building while the trigger stays. Otherwise planClaim, except the trigger stays on
 * after the claim (spec §5 labels moved). `children` are the issue numbers labelled spec:<n>, any state.
 */
export function planDecomposeClaim(spec: IssueSnapshot, children: readonly number[], run: Run): ClaimDecision {
  const decision = planClaim(spec, run);
  if (decision.outcome === "skip" || decision.outcome === "refuse") {
    return decision;
  }
  if (children.length === 0) {
    const keepTrigger = (a: Action): boolean => !(a.kind === "removeLabel" && a.label === trigger(run.task));
    return decision.outcome === "claim" ? { ...decision, actions: decision.actions.filter(keepTrigger) } : decision;
  }
  const list = [...children]
    .sort((a, b) => a - b)
    .map((n) => `#${n}`)
    .join(", ");
  return {
    outcome: "refuse",
    reason: `already split into ${list}`,
    actions: [
      {
        kind: "comment",
        body: `${marker(run.task, "refused")}\nFactory ${run.task} refused: this spec is already split into ${list}, and a spec is split once. The queue builds them while ${trigger(run.task)} stays on: ${run.runUrl}`,
      },
    ],
  };
}

/** A child issue to open (POST /issues). */
export interface ChildIssue {
  title: string;
  body: string;
  labels: string[];
}

/**
 * Spec §5 queue inputs: the body opens with the lines the queue reads (queue.ts parseChildHeader), written by the
 * code, then the agent's text, defused. `dependsOn` are the issue numbers the earlier positions were filed as.
 */
export function childIssue(
  spec: number,
  child: ChildPlan,
  position: number,
  total: number,
  dependsOn: readonly number[],
  runUrl: string,
): ChildIssue {
  const depends = dependsOn.length === 0 ? "none" : dependsOn.map((n) => `#${n}`).join(", ");
  const header = [`Part of #${spec}`, `Position: ${position} of ${total}`, `Depends on: ${depends}`, `Shape: ${defuse(child.shape.trim())}`];
  return {
    // Defused too: it becomes the PR title (implement-step.ts pr).
    title: defuse(child.title.trim()),
    body: `${header.join("\n")}\n\n${defuse(child.body.trim())}\n\nFactory implement-spec run: ${runUrl}\n`,
    labels: [specLabel(spec), QUEUED],
  };
}

/** A child as filed: its issue number, title and the issue numbers it depends on. */
export interface FiledChild {
  number: number;
  title: string;
  dependsOn: number[];
}

/** Spec §5 outputs: the filed children listed on the spec (marked `plan`, never a run), and the claim released. */
export function planSplit(filed: readonly FiledChild[], run: Run): Action[] {
  const lines = filed.map((child, index) => {
    const after = child.dependsOn.length === 0 ? "" : ` (after ${child.dependsOn.map((n) => `#${n}`).join(", ")})`;
    return `${index + 1}. #${child.number} ${child.title}${after}`;
  });
  return [
    {
      kind: "comment",
      body: `${marker(run.task, "plan")}\nFactory split this spec into ${filed.length} issues, built by the queue in dependency order while ${trigger(run.task)} stays on:\n\n${lines.join("\n")}\n\n${run.runUrl}`,
    },
    { kind: "removeLabel", label: IN_PROGRESS },
  ];
}

/**
 * A blocked answer or a refused plan files nothing. The trigger comes off with the claim, so re-applying it is how
 * a human retries (a label already on starts no run).
 */
export function planDecomposeRefusal(reason: string, run: Run): Action[] {
  return [
    { kind: "removeLabel", label: IN_PROGRESS },
    { kind: "removeLabel", label: trigger(run.task) },
    { kind: "addLabel", label: BLOCKED },
    {
      kind: "comment",
      body: `${marker(run.task, "blocked")}\nFactory ${run.task} filed no issue: ${defuse(reason)}. Answer it in the spec, then re-apply ${trigger(run.task)} to retry. ${run.runUrl}`,
    },
  ];
}

/**
 * Spec §5: the release, with the spec's labels as read now. Once the plan was applied or refused the claim is off
 * and nothing more happens; a failure while claimed also takes the trigger off, so re-applying it retries.
 */
export function planDecomposeRelease(status: JobStatus, run: Run, labels: readonly string[]): Action[] {
  if (!labels.includes(IN_PROGRESS)) {
    return [];
  }
  const actions = planRelease(status, run);
  return status === "success" ? actions : [actions[0] as Action, { kind: "removeLabel", label: trigger(run.task) }, ...actions.slice(1)];
}
