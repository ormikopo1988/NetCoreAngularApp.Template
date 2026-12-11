import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { IssueSnapshot } from "./decisions.ts";
import { CHAIN_CAP, chainOf, parseChildHeader, planQueue, type ChildFacts, type QueueRun, type SpecFacts } from "./queue.ts";

const RUN_URL = "https://github.com/o/r/actions/runs/42";
const OWNER = 4105189;
const BOT_ID = 366513017;
const RUN: QueueRun = { trustedIds: String(OWNER), botLogin: "app[bot]", botId: BOT_ID, runUrl: RUN_URL };
const LABELED_AT = "2026-12-10T10:00:00Z";

const header = (position: number, dependsOn: number[], total = 3): string =>
  `Part of #12\nPosition: ${position} of ${total}\nDepends on: ${dependsOn.length === 0 ? "none" : dependsOn.map((n) => `#${n}`).join(", ")}\nShape: s\n\nBuild it.`;

/** Child #(39 + position), written by the App, queued by it. */
function child(position: number, dependsOn: number[] = [], overrides: Partial<ChildFacts> = {}): ChildFacts {
  return {
    number: 39 + position,
    author: "app[bot]",
    open: true,
    labels: ["spec:12", "agent:queued"],
    body: header(position, dependsOn),
    history: { labeledAt: LABELED_AT, labeledBy: BOT_ID, edits: [] },
    ...overrides,
  };
}

const closed = (c: ChildFacts): ChildFacts => ({ ...c, open: false, labels: ["spec:12"] });
/** Built: off the queue, its PR waiting for merge. */
const built = (c: ChildFacts): ChildFacts => ({ ...c, labels: ["spec:12"] });
const blocked = (c: ChildFacts): ChildFacts => ({ ...c, labels: ["spec:12", "agent:blocked"] });

function spec(children: ChildFacts[], overrides: Partial<IssueSnapshot> = {}, number = 12): SpecFacts {
  return {
    number,
    snapshot: { labels: ["agent:implement-spec"], comments: [], labeledAt: LABELED_AT, labeledBy: OWNER, edits: [], ...overrides },
    children,
  };
}

const claimComment = (chain: number): { kind: "comment"; body: string } => ({
  kind: "comment",
  body: `<!-- factory:implement -->\nFactory implement run (queue: spec #12, chain ${chain} of ${CHAIN_CAP}) claimed this issue: ${RUN_URL}`,
});

describe("parseChildHeader", () => {
  test("reads the four lines decompose writes", () => {
    assert.deepEqual(parseChildHeader(header(2, [40, 41])), { spec: 12, position: 2, total: 3, dependsOn: [40, 41] });
  });

  test("reads nothing from a body that does not open with them", () => {
    assert.equal(parseChildHeader(`Intro\n${header(1, [])}`), undefined);
  });
});

describe("chainOf", () => {
  test("is the highest chain:<n> label, 0 without one", () => {
    assert.equal(chainOf(["chain:2", "chain:3", "bug"]), 3);
    assert.equal(chainOf(["agent:implement-spec"]), 0);
  });
});

describe("planQueue (spec §5 Decompose and queue)", () => {
  test("builds the frontier in dependency order: the lowest position whose dependencies are all closed", () => {
    // #40 closed; #41 depends on #42 (still queued); #42 depends on #40 only: #42 is the frontier.
    const plan = planQueue([spec([closed(child(1)), child(2, [42]), child(3, [40])], { labels: ["agent:implement-spec", "chain:1"] })], RUN);

    assert.deepEqual(plan.build, { spec: 12, child: 42, chain: 2 });
    // The count first: a build is never left uncounted when a later write fails.
    assert.deepEqual(plan.issues, [
      {
        number: 12,
        actions: [
          { kind: "removeLabel", label: "chain:1" },
          { kind: "addLabel", label: "chain:2" },
        ],
      },
      {
        number: 42,
        actions: [
          { kind: "removeLabel", label: "agent:queued" },
          { kind: "addLabel", label: "agent:in-progress" },
          claimComment(2),
        ],
      },
    ]);
  });

  test("waits while a dependency is built but not merged (open, off the queue)", () => {
    const plan = planQueue([spec([built(child(1)), child(2, [40])])], RUN);

    assert.equal(plan.build, undefined);
    assert.deepEqual(plan.issues, []);
  });

  test("waits while a child is being built", () => {
    const building = { ...child(1), labels: ["spec:12", "agent:in-progress"] };

    assert.deepEqual(planQueue([spec([building, child(2)])], RUN), { issues: [], notes: ["spec #12: waiting, #40 is being built"] });
  });

  test("a failed child stays parked (agent:blocked) and the queue moves on to the next frontier issue", () => {
    const plan = planQueue([spec([blocked(child(1)), child(2, [40]), child(3)])], RUN);

    assert.deepEqual(plan.build, { spec: 12, child: 42, chain: 1 });
  });

  test("drained with a parked child: the trigger comes off and needs-a-human goes on", () => {
    const plan = planQueue([spec([blocked(child(1)), child(2, [40]), closed(child(3))])], RUN);

    assert.equal(plan.build, undefined);
    assert.deepEqual(plan.issues, [
      {
        number: 12,
        actions: [
          { kind: "removeLabel", label: "agent:implement-spec" },
          { kind: "removeLabel", label: "agent:blocked" },
          { kind: "addLabel", label: "needs-a-human" },
          {
            kind: "comment",
            body: `<!-- factory:queue:drained -->\nFactory queue stopped: nothing left to build without a human. Open: #40 (agent:blocked), #41 (agent:queued, waits on #40). Unpark them (re-apply agent:queued, or build by hand), then re-apply agent:implement-spec. ${RUN_URL}`,
          },
        ],
      },
    ]);
  });

  test("at the chain cap, with a build due, the trigger comes off and needs-a-human goes on", () => {
    const plan = planQueue([spec([child(1)], { labels: ["agent:implement-spec", `chain:${CHAIN_CAP}`] })], RUN);

    assert.equal(plan.build, undefined);
    assert.deepEqual(plan.issues, [
      {
        number: 12,
        actions: [
          { kind: "removeLabel", label: "agent:implement-spec" },
          { kind: "removeLabel", label: "agent:blocked" },
          { kind: "addLabel", label: "needs-a-human" },
          {
            kind: "comment",
            body: `<!-- factory:queue:cap -->\nFactory queue stopped: this spec reached chain:${CHAIN_CAP}, the cap of ${CHAIN_CAP} builds, with #40 still to build. A human takes it from here: ${RUN_URL}`,
          },
        ],
      },
    ]);
  });

  test("at the cap with no build due, the queue still waits for merges and ends done: 12 children, 12 builds", () => {
    const capped = { labels: ["agent:implement-spec", `chain:${CHAIN_CAP}`] };

    assert.deepEqual(planQueue([spec([closed(child(1)), built(child(2))], capped)], RUN).issues, []);
    assert.equal(planQueue([spec([closed(child(1)), closed(child(2))], capped)], RUN).issues[0]?.actions.length, 2);
  });

  test("every child closed: the spec is done, the trigger comes off", () => {
    const plan = planQueue([spec([closed(child(1)), closed(child(2))])], RUN);

    assert.deepEqual(plan.issues, [
      {
        number: 12,
        actions: [
          { kind: "removeLabel", label: "agent:implement-spec" },
          { kind: "comment", body: `<!-- factory:queue:done -->\nFactory queue done: all 2 issues of this spec are closed. ${RUN_URL}` },
        ],
      },
    ]);
  });

  test("a spec not split yet, or being split, waits", () => {
    assert.deepEqual(planQueue([spec([])], RUN).issues, []);
    assert.deepEqual(planQueue([spec([child(1)], { labels: ["agent:implement-spec", "agent:in-progress"] })], RUN).issues, []);
  });

  test("ignores children the App did not write, or whose lines name another spec", () => {
    const forged = child(1, [], { author: "mallory" });
    const other = child(2, [], { body: header(2, []).replace("#12", "#99") });

    assert.deepEqual(planQueue([spec([forged, other])], RUN).issues, []);
  });

  test("spec §6 item 2: refuses a spec whose trigger an outsider applied", () => {
    const plan = planQueue([spec([child(1)], { labeledBy: 999 })], RUN);

    assert.equal(plan.build, undefined);
    assert.deepEqual(plan.issues[0]?.actions.slice(0, 3), [
      { kind: "removeLabel", label: "agent:implement-spec" },
      { kind: "removeLabel", label: "agent:blocked" },
      { kind: "addLabel", label: "needs-a-human" },
    ]);
  });

  test("spec §6 item 4: a child an outsider edited after it was queued is parked for a human, and the next is built", () => {
    const edited = child(1, [], { history: { labeledAt: LABELED_AT, labeledBy: BOT_ID, edits: [{ editorId: 999, at: "2026-12-10T11:00:00Z" }] } });

    const plan = planQueue([spec([edited, child(2)])], RUN);

    assert.deepEqual(plan.build, { spec: 12, child: 41, chain: 1 });
    assert.deepEqual(plan.issues[0], {
      number: 40,
      actions: [
        { kind: "removeLabel", label: "agent:queued" },
        { kind: "addLabel", label: "needs-a-human" },
        {
          kind: "comment",
          body: `<!-- factory:queue:refused -->\nFactory queue parked this issue: its text was edited after agent:queued was applied, by user 999 at 2026-12-10T11:00:00Z, who is not trusted. A trusted person reads it and re-applies agent:queued: ${RUN_URL}`,
        },
      ],
    });
  });

  test("a child an outsider queued is parked too", () => {
    const plan = planQueue([spec([child(1, [], { history: { labeledAt: LABELED_AT, labeledBy: 999, edits: [] } })])], RUN);

    assert.equal(plan.build, undefined);
    assert.equal(plan.issues[0]?.number, 40);
  });

  test("spec §5 throttle: yields while an implement run holds an issue (one implement-type run at a time)", () => {
    assert.deepEqual(planQueue([spec([child(1)])], RUN, 77), { issues: [], notes: ["waiting, an implement run holds #77"] });
  });

  test("spec §5 Implement loop cap: a child already built twice is parked for a human, and the next is built", () => {
    const plan = planQueue([spec([child(1, [], { implementRuns: 2 }), child(2)])], RUN);

    assert.deepEqual(plan.build, { spec: 12, child: 41, chain: 1 });
    assert.deepEqual(plan.issues[0], {
      number: 40,
      actions: [
        { kind: "removeLabel", label: "agent:queued" },
        { kind: "addLabel", label: "needs-a-human" },
        {
          kind: "comment",
          body: `<!-- factory:queue:cap -->\nFactory queue parked this issue: it already had 2 implement runs (the cap). A human takes it from here: ${RUN_URL}`,
        },
      ],
    });
  });

  test("a failed child a human re-queued (agent:queued back on) is built again, its agent:blocked taken off", () => {
    const requeued = { ...child(1), labels: ["spec:12", "agent:blocked", "agent:queued"] };

    const plan = planQueue([spec([requeued])], RUN);

    assert.deepEqual(plan.build, { spec: 12, child: 40, chain: 1 });
    assert.deepEqual(plan.issues[1]?.actions.slice(0, 3), [
      { kind: "removeLabel", label: "agent:queued" },
      { kind: "removeLabel", label: "agent:blocked" },
      { kind: "addLabel", label: "agent:in-progress" },
    ]);
  });

  test("one build per run: the oldest spec with a frontier wins, later specs wait", () => {
    const second = spec([{ ...child(1), number: 60, body: header(1, []).replace("#12", "#50") }], {}, 50);

    const plan = planQueue([second, spec([child(1)])], RUN);

    assert.deepEqual(plan.build, { spec: 12, child: 40, chain: 1 });
    assert.ok(plan.issues.every((issue) => issue.number !== 50 && issue.number !== 60));
  });
});
