// The factory's decisions (docs/factory/spec.md §7 step 11): pure functions, facts in, decision out.
// No I/O here; scripts/factory/github.ts carries out the actions against GitHub.

export interface GateDecision {
  go: boolean;
  reason?: string;
}

/**
 * Spec §6 item 1: only a sender in FACTORY_TRUSTED_IDS (comma-separated GitHub user ids) may start a run.
 * Runs before the App token exists, so a refused run writes nothing.
 */
export function gate(senderId: number, trustedIds: string): GateDecision {
  const trusted = trustedIds
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id !== "")
    .map(Number);
  if (trusted.length === 0) {
    return { go: false, reason: "FACTORY_TRUSTED_IDS is empty: nobody may start a run" };
  }
  return trusted.includes(senderId)
    ? { go: true }
    : { go: false, reason: `sender ${senderId} is not in FACTORY_TRUSTED_IDS` };
}

/** The event facts the sender gate reads (guard.ts sender). */
export interface SenderFacts {
  senderId: number;
  /** The label applied, on a `labeled` event. */
  label?: string | undefined;
  /** The PR's author, on a pull_request event; undefined on issues and other events. */
  pullRequestAuthorId?: number | undefined;
}

/**
 * Spec §6 item 1 plus the implement hand-off (spec §5 Review trigger, decided #30): a sender in FACTORY_TRUSTED_IDS,
 * or the App's own bot (FACTORY_APP_BOT_ID) labelling `agent:review` on a pull request the bot opened. The bot is
 * trusted for nothing else; FACTORY_TRUSTED_IDS stays people only.
 */
export function senderGate(facts: SenderFacts, trustedIds: string, appBotId: string): GateDecision {
  const people = gate(facts.senderId, trustedIds);
  const bot = Number(appBotId.trim());
  const handoff =
    appBotId.trim() !== "" &&
    facts.senderId === bot &&
    facts.label === trigger("review") &&
    facts.pullRequestAuthorId === bot;
  return people.go || !handoff ? people : { go: true };
}

/**
 * Spec §6 item 10: a schedule event has no sender; it runs as the repository, and only from the default branch's
 * workflow file, so it goes. Every other event is judged by its sender (senderGate); one without a sender is refused.
 * The App's bot may dispatch a workflow that hands its gate FACTORY_APP_BOT_ID (the queue, dispatched by itself, decompose
 * and implement: spec §5 Decompose and queue); that workflow judges each spec's own trigger instead (spec §6 item 2).
 */
export function eventGate(
  eventName: string,
  facts: SenderFacts | undefined,
  trustedIds: string,
  appBotId: string,
): GateDecision {
  if (eventName === "schedule") {
    return { go: true };
  }
  if (eventName === "workflow_dispatch" && facts !== undefined && appBotId.trim() !== "" && facts.senderId === Number(appBotId.trim())) {
    return { go: true };
  }
  return facts === undefined
    ? { go: false, reason: `the ${eventName} event has no sender` }
    : senderGate(facts, trustedIds, appBotId);
}

/** The tasks the factory runs; each is started by the label `agent:<task>`, except retro (a merged factory PR). */
export type Task = "tracer" | "review" | "implement" | "explore" | "implement-spec" | "retro";

/** Runs per issue or PR before the factory stops and asks a human (spec §5 loop caps). */
export const LOOP_CAPS: Record<Task, number> = { tracer: 3, review: 3, implement: 2, explore: 2, "implement-spec": 2, retro: 1 };

/** What each task's trigger label sits on, as status comments name it. */
const SUBJECTS: Record<Task, string> = {
  tracer: "issue",
  review: "pull request",
  implement: "issue",
  explore: "issue",
  "implement-spec": "issue",
  retro: "pull request",
};

export const IN_PROGRESS = "agent:in-progress";
export const BLOCKED = "agent:blocked";
export const NEEDS_A_HUMAN = "needs-a-human";

/** The one run being decided about. */
export interface Run {
  task: Task;
  /** FACTORY_TRUSTED_IDS, as gate() reads it: who may edit the issue text after the trigger. */
  trustedIds: string;
  /** The App's login, `<slug>[bot]`: only its marked comments count as runs. */
  botLogin: string;
  runUrl: string;
}

/** The issue as read from the API when the run starts (not the event payload, which can be stale). */
export interface IssueSnapshot {
  labels: string[];
  comments: { author: string; body: string }[];
  /** When the trigger label was last applied (ISO 8601); undefined when no such label event was found. */
  labeledAt: string | undefined;
  /** Who applied it then (user id; null: unknown). Read for explore, whose batch holds issues other events labelled. */
  labeledBy?: number | null;
  /** Every change to the text an agent reads: body edits and title renames, with the editor's user id (null: unknown). */
  edits: Edit[];
}

export interface Edit {
  editorId: number | null;
  /** ISO 8601 */
  at: string;
}

export type Action =
  | { kind: "addLabel"; label: string }
  | { kind: "removeLabel"; label: string }
  | { kind: "comment"; body: string }
  /** Spec §5 Explore: close with state_reason duplicate; the id (not the number) of the issue it duplicates. */
  | { kind: "closeAsDuplicate"; duplicateIssueId: number };

export interface ClaimDecision {
  outcome: "claim" | "skip" | "refuse" | "cap";
  reason: string;
  actions: Action[];
}

export const trigger = (task: Task): string => `agent:${task}`;
/**
 * Hidden marker opening each status comment. The plain one counts a run (loop cap); `cap`, `blocked`,
 * `refused`, `verdict`, `plan` (decompose's list of the issues it filed) and `done` (retro's result) mark the other
 * status comments and never count; `findings` marks explore's findings, the one App comment an agent reads (agentComments).
 */
export const marker = (task: Task, kind?: "cap" | "blocked" | "refused" | "verdict" | "findings" | "plan" | "done"): string => {
  const name = kind === undefined ? task : `${task}:${kind}`;
  return `<!-- factory:${name} -->`;
};

/** An issue comment as the agent might see it; `association` is the API's `author_association`. */
export interface Comment {
  author: string;
  association: string;
  body: string;
}

const TRUSTED_ASSOCIATIONS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const ANY_MARKER = "<!-- factory:";

/**
 * Spec §6 item 3: the comments whose text may reach an agent. Only people with write access wrote them, and
 * none carries a factory marker (the factory's own status comments, or someone quoting one back). Given the App's
 * login, the App's comments that open with explore's findings marker count too (spec §5 Implement inputs; defused
 * when posted): only that marker lets an App comment through, so one that forgot its marker stays out (#37).
 */
export function agentComments<C extends Comment>(comments: readonly C[], botLogin?: string): C[] {
  const findings = marker("explore", "findings");
  return comments.filter(
    (c) =>
      (TRUSTED_ASSOCIATIONS.has(c.association) && !c.body.includes(ANY_MARKER)) ||
      (botLogin !== undefined && c.author === botLogin && c.body.startsWith(findings)),
  );
}

/** The JSON in `text`, or undefined when it is not JSON (an agent-written file is read as data, never trusted to parse). */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** `${{ job.status }}` values, parsed at the edge (review-step.ts). */
export const JOB_STATUSES = ["success", "failure", "cancelled"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** `${{ needs.<job>.result }}` values. */
const JOB_RESULTS = ["success", "failure", "cancelled", "skipped"] as const;

function oneOf<T extends string>(name: string, value: string, allowed: readonly T[]): T {
  const found = allowed.find((a) => a === value);
  if (found === undefined) {
    throw new Error(`${name} '${value}' is not one of ${allowed.join(", ")}`);
  }
  return found;
}

/**
 * The status the release reports (#88): the agent ran in a job of its own, so the release job's own status
 * (`job.status`) is not the run's. A skipped agent job means the claim job failed after claiming.
 */
export function runStatus(agentResult: string, jobStatus: string): JobStatus {
  const agent = oneOf("AGENT_RESULT", agentResult, JOB_RESULTS);
  const own = oneOf("JOB_STATUS", jobStatus, JOB_STATUSES);
  if (agent === "success") {
    return own;
  }
  return agent === "cancelled" ? "cancelled" : "failure";
}

/** Spec §5: claim the issue for this run, or say why not. */
export function planClaim(issue: IssueSnapshot, run: Run): ClaimDecision {
  if (!issue.labels.includes(trigger(run.task))) {
    return { outcome: "skip", reason: `label ${trigger(run.task)} is no longer on the issue`, actions: [] };
  }
  if (issue.labels.includes(IN_PROGRESS)) {
    return { outcome: "skip", reason: `another run holds ${IN_PROGRESS}`, actions: [] };
  }
  const refusal = outsiderEdit(issue, run);
  if (refusal !== undefined) {
    return refusal;
  }
  const cap = LOOP_CAPS[run.task];
  const runNumber = earlierRuns(issue, run) + 1;
  if (runNumber > cap) {
    return {
      outcome: "cap",
      reason: `loop cap ${cap} reached`,
      actions: [
        ...handToHuman(issue, run),
        {
          kind: "comment",
          body: `${marker(run.task, "cap")}\nFactory ${run.task} stopped: this ${SUBJECTS[run.task]} already had ${cap} ${run.task} runs (the cap). A human takes it from here: ${run.runUrl}`,
        },
      ],
    };
  }
  return {
    outcome: "claim",
    reason: `run ${runNumber} of ${cap}`,
    actions: [
      { kind: "addLabel", label: IN_PROGRESS },
      { kind: "removeLabel", label: trigger(run.task) },
      // Re-applying the trigger is how a human clears agent:blocked (spec §5 human re-entry).
      ...unblock(issue),
      {
        kind: "comment",
        body: `${marker(run.task)}\nFactory ${run.task} run ${runNumber} of ${cap} claimed this ${SUBJECTS[run.task]}: ${run.runUrl}`,
      },
    ],
  };
}

/**
 * Spec §6 item 4: the trusted label approves the issue text as of the label time. An edit after it by anyone
 * outside FACTORY_TRUSTED_IDS takes the trigger off and hands the issue to a human.
 */
function outsiderEdit(issue: IssueSnapshot, run: Run): ClaimDecision | undefined {
  const label = trigger(run.task);
  const refuse = (reason: string, comment: string): ClaimDecision => ({
    outcome: "refuse",
    reason,
    actions: [
      ...handToHuman(issue, run),
      {
        kind: "comment",
        body: `${marker(run.task, "refused")}\nFactory ${run.task} refused: ${comment}. A trusted person reads the text and re-applies ${label} to run: ${run.runUrl}`,
      },
    ],
  });
  if (issue.labeledAt === undefined) {
    return refuse(`no ${label} label event found on the issue`, `no ${label} label event was found to approve the text`);
  }
  const labeledAt = Date.parse(issue.labeledAt);
  const late = issue.edits.find(
    (edit) => Date.parse(edit.at) > labeledAt && (edit.editorId === null || !gate(edit.editorId, run.trustedIds).go),
  );
  if (late === undefined) {
    return undefined;
  }
  const editor = late.editorId === null ? "an unknown user" : `user ${late.editorId}`;
  return refuse(
    `issue text edited after the trigger by ${editor} at ${late.at}`,
    `the issue text was edited after ${label} was applied, by ${editor} at ${late.at}, who is not trusted`,
  );
}

function unblock(issue: IssueSnapshot): Action[] {
  return issue.labels.includes(BLOCKED) ? [{ kind: "removeLabel", label: BLOCKED }] : [];
}

/**
 * The cap and the outsider-edit refusal hand the subject to a human: the trigger and agent:blocked come off
 * (re-applying the trigger cannot retry any more), needs-a-human goes on (#92).
 */
export function handToHuman(issue: IssueSnapshot, run: Run): Action[] {
  return [{ kind: "removeLabel", label: trigger(run.task) }, ...unblock(issue), { kind: "addLabel", label: NEEDS_A_HUMAN }];
}

/** Spec §5 loop cap: runs are counted from the App's own marked status comments; a forged marker does not count. */
function earlierRuns(issue: IssueSnapshot, run: Run): number {
  const runStarted = marker(run.task);
  return issue.comments.filter((c) => c.author === run.botLogin && c.body.includes(runStarted)).length;
}

/**
 * Spec §5: release the claim whatever happened; the workflow runs this in an always() step. `retry` is the label a
 * human re-applies to retry: the task's trigger, or agent:queued for a child the queue built.
 */
export function planRelease(status: JobStatus, run: Run, retry: string = trigger(run.task)): Action[] {
  const release: Action = { kind: "removeLabel", label: IN_PROGRESS };
  if (status === "success") {
    return [release];
  }
  return [
    release,
    { kind: "addLabel", label: BLOCKED },
    {
      kind: "comment",
      body: `${marker(run.task, "blocked")}\nFactory ${run.task} run ended: ${status}. See ${run.runUrl}; re-apply ${retry} to retry.`,
    },
  ];
}

/**
 * Spec §6 item 8: paths no factory run may change; a push touching one is refused.
 * Globs from the repository root: `**` crosses folders, `*` stays inside one name.
 */
export const PROTECTED_PATHS = [
  ".github/**",
  ".githooks/**",
  "scripts/check*.sh",
  "scripts/ratchets/**",
  "Directory.Build.targets",
  ".gitleaksignore",
  "docs/factory/**",
  "scripts/factory/**",
  ".claude/skills/**",
];

const protectedPatterns = PROTECTED_PATHS.map(globToRegExp);

/** The changed paths (repository-relative, `/`-separated) that fall under PROTECTED_PATHS. */
export function protectedPaths(changed: readonly string[]): string[] {
  return changed.filter((path) => protectedPatterns.some((pattern) => pattern.test(path)));
}

/**
 * #88: the tip to push, from `git bundle list-heads` of the agent job's bundle. Exactly one head, named HEAD (the
 * agent job bundles `<start>..HEAD`): the token job pushes one branch, and fetches by a fixed name, never one
 * written on the agent's machine.
 */
export function bundleHead(listHeads: string): { ok: true; sha: string } | { ok: false; reason: string } {
  const heads = listHeads.split("\n").filter((line) => line.trim() !== "");
  if (heads.length !== 1) {
    return { ok: false, reason: `the bundle has ${heads.length} heads, want 1` };
  }
  const [sha = "", ref = ""] = (heads[0] ?? "").trim().split(/\s+/);
  if (!/^[0-9a-f]{40}$/.test(sha)) {
    return { ok: false, reason: `the bundle head '${sha}' is not a full commit id` };
  }
  if (ref !== "HEAD") {
    return { ok: false, reason: `the bundle head is '${ref}', want HEAD` };
  }
  return { ok: true, sha };
}

function globToRegExp(glob: string): RegExp {
  const source = glob
    .split(/(\*\*|\*)/)
    .map((part) => {
      if (part === "**") {
        return ".*";
      }
      if (part === "*") {
        return "[^/]*";
      }
      return part.replace(/[.+?^${}()|[\]\\]/g, String.raw`\$&`);
    })
    .join("");
  return new RegExp(`^${source}$`);
}

/** docs/factory/setup.md §1: the App's repository permissions, exactly; anything else is "none". */
export const APP_PERMISSIONS: Readonly<Record<string, string>> = {
  actions: "write",
  contents: "write",
  issues: "write",
  pull_requests: "write",
  metadata: "read",
};

/** Differences between the installation's permissions and APP_PERMISSIONS; empty when they match. */
export function appPermissionProblems(installed: Readonly<Record<string, string>>): string[] {
  const names = [...new Set([...Object.keys(APP_PERMISSIONS), ...Object.keys(installed)])].sort((a, b) =>
    a.localeCompare(b),
  );
  return names
    .map((name) => ({ name, want: APP_PERMISSIONS[name] ?? "none", has: installed[name] ?? "none" }))
    .filter(({ want, has }) => want !== has)
    .map(({ name, want, has }) => `${name}: want ${want}, has ${has}`);
}
