import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { IssueSnapshot, Run } from "./decisions.ts";
import {
  childIssue,
  MAX_CHILDREN,
  parseDecomposeAnswer,
  planDecomposeClaim,
  planDecomposeRefusal,
  planDecomposeRelease,
  planSplit,
} from "./decompose.ts";
import { parseChildHeader } from "./queue.ts";

const RUN_URL = "https://github.com/o/r/actions/runs/42";
const RUN: Run = { task: "implement-spec", trustedIds: "4105189", botLogin: "app[bot]", runUrl: RUN_URL };
const OWNER = 4105189;

const spec = (overrides: Partial<IssueSnapshot> = {}): IssueSnapshot => ({
  labels: ["agent:implement-spec"],
  comments: [],
  labeledAt: "2026-12-10T10:00:00Z",
  labeledBy: OWNER,
  edits: [],
  ...overrides,
});

const child = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  title: "Add the endpoint",
  body: "Build GET api/things.",
  depends_on: [],
  shape: "vertical slice: API and test",
  ...overrides,
});

describe("planDecomposeClaim (spec §5 Decompose and queue: a spec is split once)", () => {
  test("claims the spec and leaves agent:implement-spec on it: the queue builds while it stays", () => {
    const decision = planDecomposeClaim(spec(), [], RUN);

    assert.equal(decision.outcome, "claim");
    assert.deepEqual(decision.actions, [
      { kind: "addLabel", label: "agent:in-progress" },
      { kind: "comment", body: `<!-- factory:implement-spec -->\nFactory implement-spec run 1 of 2 claimed this issue: ${RUN_URL}` },
    ]);
  });

  test("refuses a re-label once spec:<n> children exist, and moves no label (the queue keeps going)", () => {
    const decision = planDecomposeClaim(spec(), [41, 40], RUN);

    assert.equal(decision.outcome, "refuse");
    assert.deepEqual(decision.actions, [
      {
        kind: "comment",
        body: `<!-- factory:implement-spec:refused -->\nFactory implement-spec refused: this spec is already split into #40, #41, and a spec is split once. The queue builds them while agent:implement-spec stays on: ${RUN_URL}`,
      },
    ]);
  });

  test("refuses a re-label of a split spec as a plain refusal even past decompose's loop cap (the queue resumes)", () => {
    const runs = [1, 2].map(() => ({ author: "app[bot]", body: "<!-- factory:implement-spec -->\nrun" }));

    const decision = planDecomposeClaim(spec({ comments: runs }), [40], RUN);

    assert.equal(decision.outcome, "refuse");
    assert.equal(decision.actions.length, 1);
  });

  test("refuses an outsider's edit after the label as every claim does: trigger off, needs-a-human", () => {
    const decision = planDecomposeClaim(spec({ edits: [{ editorId: 999, at: "2026-12-10T11:00:00Z" }] }), [], RUN);

    assert.equal(decision.outcome, "refuse");
    assert.deepEqual(decision.actions.slice(0, 2), [
      { kind: "removeLabel", label: "agent:implement-spec" },
      { kind: "addLabel", label: "needs-a-human" },
    ]);
  });

  test("hands the spec to a human after 2 runs", () => {
    const runs = [1, 2].map(() => ({ author: "app[bot]", body: "<!-- factory:implement-spec -->\nrun" }));

    const decision = planDecomposeClaim(spec({ comments: runs }), [], RUN);

    assert.equal(decision.outcome, "cap");
  });

  test("skips while another run holds the spec", () => {
    assert.equal(planDecomposeClaim(spec({ labels: ["agent:implement-spec", "agent:in-progress"] }), [], RUN).outcome, "skip");
  });
});

describe("parseDecomposeAnswer (spec §6 item 7: the plan is data, checked again)", () => {
  test("accepts a split of up to 12 children whose dependencies point at earlier positions", () => {
    const answer = { status: "split", children: [child(), child({ title: "Show it", depends_on: [1] })] };

    assert.deepEqual(parseDecomposeAnswer(answer), { ok: true, answer });
  });

  test("accepts a blocked answer with its reason", () => {
    const answer = { status: "blocked", blocked_reason: "The spec names no endpoint." };

    assert.deepEqual(parseDecomposeAnswer(answer), { ok: true, answer });
  });

  const refusals: [string, unknown, string][] = [
    ["not an object", [], "the answer is not an object"],
    ["unknown key", { status: "split", children: [child()], extra: 1 }, "unexpected key extra"],
    ["no children", { status: "split", children: [] }, `a split has 1 to ${MAX_CHILDREN} children`],
    ["13 children", { status: "split", children: Array.from({ length: 13 }, () => child()) }, `a split has 1 to ${MAX_CHILDREN} children`],
    ["a forward dependency", { status: "split", children: [child({ depends_on: [2] }), child()] }, "child 1 depends on 2, not an earlier position"],
    ["a self dependency", { status: "split", children: [child(), child({ depends_on: [2] })] }, "child 2 depends on 2, not an earlier position"],
    ["a repeated dependency", { status: "split", children: [child(), child({ depends_on: [1, 1] })] }, "child 2 depends on 1 twice"],
    ["a two-line title", { status: "split", children: [child({ title: "a\nb" })] }, "child 1 is not a valid child"],
    ["an empty body", { status: "split", children: [child({ body: " " })] }, "child 1 is not a valid child"],
    ["blocked without a reason", { status: "blocked" }, "a blocked answer needs a blocked_reason"],
    ["blocked with children", { status: "blocked", blocked_reason: "x", children: [child()] }, "a blocked answer has no children"],
  ];
  for (const [name, answer, reason] of refusals) {
    test(`refuses ${name}`, () => {
      assert.deepEqual(parseDecomposeAnswer(answer), { ok: false, reason });
    });
  }
});

describe("childIssue (spec §5 Decompose and queue inputs: the body lines the queue reads)", () => {
  test("opens with Part of, Position, Depends on and Shape, then the defused body, labelled spec:<n> and agent:queued", () => {
    const issue = childIssue(12, { title: "Show it", body: "Fixes #3. Ask @someone.", depends_on: [1], shape: "UI only" }, 2, 3, [40], RUN_URL);

    assert.deepEqual(issue, {
      title: "Show it",
      body: `Part of #12\nPosition: 2 of 3\nDepends on: #40\nShape: UI only\n\nFixes issue 3. Ask \`@someone\`.\n\nFactory implement-spec run: ${RUN_URL}\n`,
      labels: ["spec:12", "agent:queued"],
    });
  });

  test("defuses the agent's title too: it becomes the PR title", () => {
    const issue = childIssue(12, { title: "Fixes #3 for @someone", body: "b", depends_on: [], shape: "s" }, 1, 1, [], RUN_URL);

    assert.equal(issue.title, "Fixes issue 3 for `@someone`");
  });

  test("round-trips through the queue's parser; no dependency reads as none", () => {
    const { body } = childIssue(12, { title: "t", body: "b", depends_on: [], shape: "s" }, 1, 3, [], RUN_URL);

    assert.match(body, /^Depends on: none$/m);
    assert.deepEqual(parseChildHeader(body), { spec: 12, position: 1, total: 3, dependsOn: [] });
  });
});

describe("planSplit / planDecomposeRefusal / planDecomposeRelease (spec §5 Decompose and queue labels)", () => {
  test("a split lists the children on the spec and releases it; the trigger stays for the queue", () => {
    const actions = planSplit(
      [
        { number: 40, title: "Add the endpoint", dependsOn: [] },
        { number: 41, title: "Show it", dependsOn: [40] },
      ],
      RUN,
    );

    assert.deepEqual(actions, [
      {
        kind: "comment",
        body: `<!-- factory:implement-spec:plan -->\nFactory split this spec into 2 issues, built by the queue in dependency order while agent:implement-spec stays on:\n\n1. #40 Add the endpoint\n2. #41 Show it (after #40)\n\n${RUN_URL}`,
      },
      { kind: "removeLabel", label: "agent:in-progress" },
    ]);
  });

  test("a refused plan or blocked answer takes the trigger off, so re-applying it retries", () => {
    assert.deepEqual(planDecomposeRefusal("the spec names no endpoint", RUN), [
      { kind: "removeLabel", label: "agent:in-progress" },
      { kind: "removeLabel", label: "agent:implement-spec" },
      { kind: "addLabel", label: "agent:blocked" },
      {
        kind: "comment",
        body: `<!-- factory:implement-spec:blocked -->\nFactory implement-spec filed no issue: the spec names no endpoint. Answer it in the spec, then re-apply agent:implement-spec to retry. ${RUN_URL}`,
      },
    ]);
  });

  test("the release does nothing once the plan was applied or refused (agent:in-progress already off)", () => {
    assert.deepEqual(planDecomposeRelease("failure", RUN, ["agent:implement-spec"]), []);
  });

  test("a failure while claimed takes the trigger off too, so re-applying it retries", () => {
    const actions = planDecomposeRelease("failure", RUN, ["agent:implement-spec", "agent:in-progress"]);

    assert.deepEqual(actions.slice(0, 3), [
      { kind: "removeLabel", label: "agent:in-progress" },
      { kind: "removeLabel", label: "agent:implement-spec" },
      { kind: "addLabel", label: "agent:blocked" },
    ]);
  });

  test("a success while still claimed just releases", () => {
    assert.deepEqual(planDecomposeRelease("success", RUN, ["agent:in-progress"]), [{ kind: "removeLabel", label: "agent:in-progress" }]);
  });
});
