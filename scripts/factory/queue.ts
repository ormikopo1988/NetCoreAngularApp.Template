// The queue's decisions (docs/factory/spec.md §5 "Decompose and queue", §7 step 23): pure functions, no I/O.
// scripts/factory/queue-step.ts reads GitHub and carries these out; the build itself is an implement run
// (implement-step.ts) on the child the queue claimed.

import { BLOCKED, gate, IN_PROGRESS, LOOP_CAPS, marker, NEEDS_A_HUMAN, trigger, type Action, type Edit, type IssueSnapshot } from "./decisions.ts";
import { QUEUED } from "./decompose.ts";

/** Spec §5 loop cap: builds per spec, counted by its `chain:<n>` label; then the trigger comes off. */
export const CHAIN_CAP = 12;
export const SPEC_TRIGGER = trigger("implement-spec");
export const chainLabel = (n: number): string => `chain:${n}`;
/** The queue's own status comments on a spec or child; none counts as a run of any task. */
const queueMarker = (kind: "refused" | "cap" | "drained" | "done"): string => `<!-- factory:queue:${kind} -->`;

/** The highest `chain:<n>` label: how many children the queue has built for the spec; 0 without one. */
export function chainOf(labels: readonly string[]): number {
  return Math.max(0, ...labels.flatMap((label) => /^chain:(\d+)$/.exec(label)?.[1] ?? []).map(Number));
}

export interface ChildHeader {
  spec: number;
  position: number;
  total: number;
  dependsOn: number[];
}

const HEADER = /^Part of #(\d+)\r?\nPosition: (\d+) of (\d+)\r?\nDepends on: (none|#\d+(?:, #\d+)*)\r?\nShape: /;

/** The lines decompose.ts childIssue() opens a child's body with; undefined when the body does not open with them. */
export function parseChildHeader(body: string): ChildHeader | undefined {
  const match = HEADER.exec(body);
  if (match === null) {
    return undefined;
  }
  const [, spec = "", position = "", total = "", depends = ""] = match;
  return {
    spec: Number(spec),
    position: Number(position),
    total: Number(total),
    dependsOn: depends === "none" ? [] : depends.split(", ").map((d) => Number(d.slice(1))),
  };
}

/** A child as the queue reads it: an issue labelled spec:<n>, any state. */
export interface ChildFacts {
  number: number;
  /** The author's login: only the App's children count. */
  author: string;
  open: boolean;
  labels: string[];
  body: string;
  /** For an open queued child: when and by whom agent:queued was last applied, and every edit of its text. */
  history?: Pick<IssueSnapshot, "labeledAt" | "labeledBy" | "edits">;
  /** For an open queued child: the App's `<!-- factory:implement -->` claim comments on it (implement's loop cap). */
  implementRuns?: number;
}

/** An open spec carrying agent:implement-spec; the snapshot's label event is that trigger's. */
export interface SpecFacts {
  number: number;
  snapshot: IssueSnapshot;
  children: ChildFacts[];
}

export interface QueueRun {
  /** FACTORY_TRUSTED_IDS */
  trustedIds: string;
  /** The App's login, `<slug>[bot]`: the author of every real child. */
  botLogin: string;
  /** FACTORY_APP_BOT_ID: the App applies agent:queued when it files a child. */
  botId: number | undefined;
  runUrl: string;
}

export interface QueuePlan {
  /** The one child this run builds, and the spec's chain count after it. */
  build?: { spec: number; child: number; chain: number };
  /** Actions per issue, in order. */
  issues: { number: number; actions: Action[] }[];
  /** One line per spec that waits, for the run summary. */
  notes: string[];
}

/**
 * Spec §5 Decompose and queue: one build per run. Specs oldest first; each either waits, ends (cap, drained, done,
 * refused) or yields the build, and the first build stops the walk: later specs wait for the next run.
 */
export function planQueue(specs: readonly SpecFacts[], run: QueueRun, implementRunning?: number): QueuePlan {
  // Spec §5 throttle: one implement-type run at a time repository-wide. The queue's concurrency group cannot be
  // implement's (GitHub keeps one pending run per group: a cron run would replace a pending labelled one), so it
  // yields here instead; the next start (a child closing, a dispatch, the safety-net cron) tries again.
  if (implementRunning !== undefined) {
    return { issues: [], notes: [`waiting, an implement run holds #${implementRunning}`] };
  }
  const sorted = [...specs].sort((a, b) => a.number - b.number);
  return sorted.reduce<QueuePlan>(
    (plan, spec) => {
      if (plan.build !== undefined) {
        return plan;
      }
      const decision = planSpec(spec, run);
      return {
        ...(decision.build === undefined ? {} : { build: decision.build }),
        issues: [...plan.issues, ...decision.issues],
        notes: decision.note === undefined ? plan.notes : [...plan.notes, `spec #${spec.number}: ${decision.note}`],
      };
    },
    { issues: [], notes: [] },
  );
}

interface SpecDecision {
  build?: QueuePlan["build"];
  issues: QueuePlan["issues"];
  note?: string;
}

const wait = (note: string): SpecDecision => ({ issues: [], note });

/** The spec ends: the trigger comes off, agent:blocked off and needs-a-human on (unless `done`), and a comment says why. */
function end(spec: number, kind: "refused" | "cap" | "drained" | "done", text: string, run: QueueRun): SpecDecision {
  return {
    issues: [
      {
        number: spec,
        actions: [
          { kind: "removeLabel", label: SPEC_TRIGGER },
          // As decisions.ts handToHuman (#92): re-applying the trigger cannot retry, so agent:blocked comes off too.
          ...(kind === "done"
            ? []
            : ([
                { kind: "removeLabel", label: BLOCKED },
                { kind: "addLabel", label: NEEDS_A_HUMAN },
              ] as const)),
          { kind: "comment", body: `${queueMarker(kind)}\n${text} ${run.runUrl}` },
        ],
      },
    ],
  };
}

/** Who may have applied a label, or edited text after it: a trusted person, or (for a child) the App. */
const trustedId = (id: number | null | undefined, run: QueueRun, allowBot: boolean): boolean =>
  id !== null && id !== undefined && (gate(id, run.trustedIds).go || (allowBot && id === run.botId));

/** Spec §6 items 2 and 4: why the label or the text after it cannot be trusted; undefined when it can. */
function distrust(
  history: Pick<IssueSnapshot, "labeledAt" | "labeledBy" | "edits"> | undefined,
  label: string,
  run: QueueRun,
  allowBot: boolean,
): string | undefined {
  if (history?.labeledAt === undefined) {
    return `no ${label} label event was found`;
  }
  const who = (id: number | null | undefined): string => (id === null || id === undefined ? "an unknown user" : `user ${id}`);
  if (!trustedId(history.labeledBy, run, allowBot)) {
    return `${label} was applied by ${who(history.labeledBy)}, who is not trusted`;
  }
  const labeledAt = Date.parse(history.labeledAt);
  const late = history.edits.find((edit: Edit) => Date.parse(edit.at) > labeledAt && !trustedId(edit.editorId, run, allowBot));
  return late === undefined
    ? undefined
    : `its text was edited after ${label} was applied, by ${who(late.editorId)} at ${late.at}, who is not trusted`;
}

interface Child extends ChildFacts {
  header: ChildHeader;
}

function planSpec(spec: SpecFacts, run: QueueRun): SpecDecision {
  if (spec.snapshot.labels.includes(IN_PROGRESS)) {
    return wait("being split");
  }
  const specProblem = distrust(spec.snapshot, SPEC_TRIGGER, run, false);
  if (specProblem !== undefined) {
    return end(spec.number, "refused", `Factory queue refused this spec: ${specProblem}. A trusted person reads it and re-applies ${SPEC_TRIGGER}:`, run);
  }
  // Only the App's children, whose lines name this spec: a label anyone with triage can add proves nothing.
  const children = spec.children
    .flatMap((c) => {
      const header = parseChildHeader(c.body);
      return c.author === run.botLogin && header?.spec === spec.number ? [{ ...c, header }] : [];
    })
    .sort((a, b) => a.header.position - b.header.position);
  if (children.length === 0) {
    return wait("not split yet");
  }
  const open = children.filter((c) => c.open);
  if (open.length === 0) {
    return end(spec.number, "done", `Factory queue done: all ${children.length} issues of this spec are closed.`, run);
  }
  const building = open.find((c) => c.labels.includes(IN_PROGRESS));
  if (building !== undefined) {
    return wait(`waiting, #${building.number} is being built`);
  }
  return planFrontier(spec, children, chainOf(spec.snapshot.labels), run);
}

/** Takes a child off the queue for a human: agent:queued off, needs-a-human on, and why. */
function park(child: Child, kind: "refused" | "cap", why: string, run: QueueRun): QueuePlan["issues"][number] {
  return {
    number: child.number,
    actions: [
      { kind: "removeLabel", label: QUEUED },
      { kind: "addLabel", label: NEEDS_A_HUMAN },
      { kind: "comment", body: `${queueMarker(kind)}\nFactory queue parked this issue: ${why} ${run.runUrl}` },
    ],
  };
}

/** Dependencies still open; a number that is not one of the spec's children counts as open (never built). */
const openDependencies = (child: Child, children: readonly Child[]): number[] =>
  child.header.dependsOn.filter((d) => children.find((c) => c.number === d)?.open !== false);

/**
 * On the queue. agent:queued wins over agent:blocked and needs-a-human: the queue takes it off when it claims or
 * parks a child, so a child carrying both was re-queued by a human after it failed or was parked.
 */
const queued = (c: ChildFacts): boolean => c.labels.includes(QUEUED) && !c.labels.includes(IN_PROGRESS);

/**
 * The frontier: open queued children whose dependencies are all closed, by position. The first one trusted is
 * built; one an outsider queued or edited is parked for a human first, and the queue moves on.
 */
function planFrontier(spec: SpecFacts, children: readonly Child[], chain: number, run: QueueRun): SpecDecision {
  const frontier = children.filter((c) => c.open && queued(c) && openDependencies(c, children).length === 0);
  const parked: Child[] = [];
  const issues: QueuePlan["issues"] = [];
  for (const child of frontier) {
    const runs = child.implementRuns ?? 0;
    if (runs >= LOOP_CAPS.implement) {
      parked.push(child);
      issues.push(park(child, "cap", `it already had ${runs} implement runs (the cap). A human takes it from here:`, run));
      continue;
    }
    const problem = distrust(child.history, QUEUED, run, true);
    if (problem === undefined && chain >= CHAIN_CAP) {
      // Spec §5 loop cap: a build is due and the spec already had CHAIN_CAP of them. Checked only when one is due,
      // so a spec of 12 children still waits for its last merges and ends done.
      const cap = end(
        spec.number,
        "cap",
        `Factory queue stopped: this spec reached ${chainLabel(chain)}, the cap of ${CHAIN_CAP} builds, with #${child.number} still to build. A human takes it from here:`,
        run,
      );
      return { issues: [...issues, ...cap.issues] };
    }
    if (problem === undefined) {
      const next = chain + 1;
      // The count before the claim: a failed write never leaves a build uncounted.
      return {
        build: { spec: spec.number, child: child.number, chain: next },
        issues: [
          ...issues,
          {
            number: spec.number,
            actions: [
              ...(chain === 0 ? [] : [{ kind: "removeLabel", label: chainLabel(chain) } as const]),
              { kind: "addLabel", label: chainLabel(next) },
            ],
          },
          {
            number: child.number,
            actions: [
              { kind: "removeLabel", label: QUEUED },
              // A re-queued child: the queue's claim clears what its failure or parking left.
              ...[BLOCKED, NEEDS_A_HUMAN].filter((l) => child.labels.includes(l)).map((label) => ({ kind: "removeLabel", label }) as const),
              { kind: "addLabel", label: IN_PROGRESS },
              {
                kind: "comment",
                body: `${marker("implement")}\nFactory implement run (queue: spec #${spec.number}, chain ${next} of ${CHAIN_CAP}) claimed this issue: ${run.runUrl}`,
              },
            ],
          },
        ],
      };
    }
    parked.push(child);
    issues.push(park(child, "refused", `${problem}. A trusted person reads it and re-applies ${QUEUED}:`, run));
  }
  // As this run leaves them: the parked ones now wait for a human.
  const now = children.map((c) => (parked.includes(c) ? { ...c, labels: [...c.labels.filter((l) => l !== QUEUED), NEEDS_A_HUMAN] } : c));
  const inFlight = now.filter((c) => c.open && !c.labels.some((l) => [QUEUED, BLOCKED, NEEDS_A_HUMAN].includes(l)));
  if (inFlight.length > 0) {
    const list = inFlight.map((c) => `#${c.number}`).join(", ");
    return { issues, note: `waiting, ${list} built and not merged` };
  }
  const state = (c: Child): string => {
    const label = c.labels.includes(QUEUED) ? undefined : [BLOCKED, NEEDS_A_HUMAN].find((l) => c.labels.includes(l));
    const waits = openDependencies(c, now).map((d) => `#${d}`);
    return label ?? `${QUEUED}${waits.length === 0 ? "" : `, waits on ${waits.join(", ")}`}`;
  };
  const openList = now
    .filter((c) => c.open)
    .map((c) => `#${c.number} (${state(c)})`)
    .join(", ");
  const drained = end(
    spec.number,
    "drained",
    `Factory queue stopped: nothing left to build without a human. Open: ${openList}. Unpark them (re-apply ${QUEUED}, or build by hand), then re-apply ${SPEC_TRIGGER}.`,
    run,
  );
  return { issues: [...issues, ...drained.issues] };
}
