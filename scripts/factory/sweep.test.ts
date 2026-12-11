import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { eventGate } from "./decisions.ts";
import { lastClaim, planAlarm, planStuckClaim, scheduledWorkflows } from "./sweep.ts";

const OWNER = 4105189;

describe("eventGate (spec §6 item 10: cron runs as the repository)", () => {
  test("lets a schedule run go: it has no sender, and only the default branch's file runs on schedule", () => {
    assert.deepEqual(eventGate("schedule", undefined, "4105189", ""), { go: true });
  });

  test("checks a workflow_dispatch sender against FACTORY_TRUSTED_IDS", () => {
    assert.deepEqual(eventGate("workflow_dispatch", { senderId: OWNER }, "4105189", ""), { go: true });
    assert.deepEqual(eventGate("workflow_dispatch", { senderId: 999 }, "4105189", ""), {
      go: false,
      reason: "sender 999 is not in FACTORY_TRUSTED_IDS",
    });
  });

  test("lets the App's bot dispatch only a workflow that names it (FACTORY_APP_BOT_ID: the queue's self-dispatch)", () => {
    assert.deepEqual(eventGate("workflow_dispatch", { senderId: 366513017 }, "4105189", "366513017"), { go: true });
    assert.equal(eventGate("workflow_dispatch", { senderId: 366513017 }, "4105189", "").go, false);
    assert.equal(eventGate("issues", { senderId: 366513017, label: "agent:implement" }, "4105189", "366513017").go, false);
  });

  test("refuses any other event that carries no sender", () => {
    assert.deepEqual(eventGate("issues", undefined, "4105189", ""), { go: false, reason: "the issues event has no sender" });
  });
});

const BOT = "ormikopo1988-factory[bot]";
const SWEEP_URL = "https://github.com/o/r/actions/runs/900";
const NOW = new Date("2026-12-09T12:00:00Z");
const claimComment = (task: string, runId: number): { author: string; body: string } => ({
  author: BOT,
  body: `<!-- factory:${task} -->\nFactory ${task} run 1 of 2 claimed this issue: https://github.com/o/r/actions/runs/${runId}`,
});

describe("lastClaim", () => {
  test("finds the task and run of the App's latest claim comment", () => {
    const comments = [claimComment("implement", 1), { author: "someone", body: "hi" }, claimComment("implement", 2)];

    assert.deepEqual(lastClaim(comments, BOT), { task: "implement", runId: 2 });
  });

  test("finds an explore claim (spec §5 Explore claims with agent:in-progress too)", () => {
    assert.deepEqual(lastClaim([claimComment("explore", 5)], BOT), { task: "explore", runId: 5 });
  });

  test("finds a decompose claim on a spec (agent:implement-spec), not mistaking it for implement", () => {
    assert.deepEqual(lastClaim([claimComment("implement-spec", 6)], BOT), { task: "implement-spec", runId: 6 });
  });

  test("ignores forged claim comments and the App's other status comments", () => {
    const comments = [
      claimComment("review", 7),
      { ...claimComment("review", 8), author: "outsider" },
      { author: BOT, body: "<!-- factory:review:blocked -->\nFactory review run ended: failure. See https://github.com/o/r/actions/runs/9" },
    ];

    assert.deepEqual(lastClaim(comments, BOT), { task: "review", runId: 7 });
  });

  test("is undefined when the App never claimed", () => {
    assert.equal(lastClaim([{ author: "owner", body: "agent:in-progress by hand" }], BOT), undefined);
  });
});

describe("planStuckClaim (spec §6 item 11)", () => {
  const minutesAgo = (minutes: number): string => new Date(NOW.getTime() - minutes * 60_000).toISOString();
  const facts = {
    number: 5,
    claimedAt: minutesAgo(91),
    claim: { task: "implement" as const, runId: 42 },
    runStatus: "completed",
  };

  test("clears a claim older than 90 minutes whose run has ended, and says how to retry", () => {
    const decision = planStuckClaim(facts, NOW, SWEEP_URL);

    assert.equal(decision.stuck, true);
    assert.deepEqual(decision.actions.slice(0, 2), [
      { kind: "removeLabel", label: "agent:in-progress" },
      { kind: "addLabel", label: "agent:blocked" },
    ]);
    const comment = decision.actions[2];
    assert.equal(comment?.kind, "comment");
    assert.match(comment.kind === "comment" ? comment.body : "", /^<!-- factory:sweep -->\n/);
    assert.match(comment.kind === "comment" ? comment.body : "", /runs\/42 .*completed.*re-apply agent:implement to retry.*runs\/900/is);
  });

  test("keeps a claim 90 minutes old or younger: its run may still be starting or finishing", () => {
    assert.deepEqual(planStuckClaim({ ...facts, claimedAt: minutesAgo(90) }, NOW, SWEEP_URL), {
      stuck: false,
      reason: "claimed 90 min ago, under 90",
      actions: [],
    });
  });

  for (const status of ["queued", "in_progress", "waiting", "pending", "requested"]) {
    test(`keeps an old claim whose run is ${status}`, () => {
      const decision = planStuckClaim({ ...facts, runStatus: status }, NOW, SWEEP_URL);

      assert.equal(decision.stuck, false);
      assert.deepEqual(decision.actions, []);
    });
  }

  test("clears an old claim no run made (the label applied by hand, or its run deleted)", () => {
    const decision = planStuckClaim({ ...facts, claim: undefined, runStatus: undefined }, NOW, SWEEP_URL);

    assert.equal(decision.stuck, true);
    const comment = decision.actions[2];
    assert.match(comment?.kind === "comment" ? comment.body : "", /no claiming run found.*re-apply the trigger label to retry/is);
  });

  test("treats a claim with no label event found as old: only a running run keeps it", () => {
    assert.equal(planStuckClaim({ ...facts, claimedAt: undefined }, NOW, SWEEP_URL).stuck, true);
    assert.equal(planStuckClaim({ ...facts, claimedAt: undefined, runStatus: "in_progress" }, NOW, SWEEP_URL).stuck, false);
  });
});

describe("planAlarm (spec §6 item 11: one factory:alarm issue)", () => {
  const failed = {
    id: 77,
    workflow: "Factory implement",
    path: ".github/workflows/factory-implement.yml",
    conclusion: "failure",
    htmlUrl: "https://github.com/o/r/actions/runs/77",
  };
  const alarmIssue = { number: 3, author: BOT, open: true, texts: [{ author: BOT, body: "<!-- factory:alarm -->\nfirst" }] };
  const input = { runs: [failed], crons: [], alarmIssues: [], botLogin: BOT, now: NOW, sweepRunUrl: SWEEP_URL };

  test("opens the alarm issue for a failed factory run when there is none", () => {
    const plan = planAlarm(input);

    assert.equal(plan.kind, "open");
    assert.equal(plan.kind === "open" ? plan.title : "", "Factory alarm");
    assert.match(plan.kind === "open" ? plan.body : "", /^<!-- factory:alarm -->\n.*Factory implement.*failure.*runs\/77/s);
  });

  test("comments on the open alarm issue instead of opening a second one", () => {
    const plan = planAlarm({ ...input, alarmIssues: [alarmIssue] });

    assert.equal(plan.kind, "comment");
    assert.equal(plan.kind === "comment" ? plan.issueNumber : 0, 3);
    assert.match(plan.kind === "comment" ? plan.body : "", /runs\/77/);
  });

  test("comments on the oldest when, somehow, the App has two open", () => {
    const plan = planAlarm({ ...input, alarmIssues: [{ ...alarmIssue, number: 9 }, alarmIssue] });

    assert.equal(plan.kind === "comment" ? plan.issueNumber : 0, 3);
  });

  test("never reports a run twice: one the App already named on an alarm issue, open or closed, is skipped", () => {
    const reported = { ...alarmIssue, open: false, texts: [{ author: BOT, body: "<!-- factory:alarm -->\nhttps://github.com/o/r/actions/runs/77" }] };

    assert.deepEqual(planAlarm({ ...input, alarmIssues: [reported] }), { kind: "none" });
  });

  test("an alarm issue or comment by anyone but the App counts for nothing", () => {
    const forged = { number: 4, author: "outsider", open: true, texts: [{ author: "outsider", body: "runs/77" }] };
    const quoted = { ...alarmIssue, texts: [{ author: "outsider", body: "https://github.com/o/r/actions/runs/77" }] };

    assert.equal(planAlarm({ ...input, alarmIssues: [forged] }).kind, "open");
    assert.equal(planAlarm({ ...input, alarmIssues: [quoted] }).kind, "comment");
  });

  test("ignores successful, cancelled and skipped runs, and other workflows' failures", () => {
    const runs = [
      { ...failed, conclusion: "success" },
      { ...failed, conclusion: "cancelled" },
      { ...failed, conclusion: "skipped" },
      { ...failed, conclusion: null },
      { ...failed, workflow: "Build", path: ".github/workflows/build.yml" },
    ];

    assert.deepEqual(planAlarm({ ...input, runs }), { kind: "none" });
  });

  test("reports timed-out and start-up failures too", () => {
    const runs = [
      { ...failed, id: 1, conclusion: "timed_out", htmlUrl: "https://github.com/o/r/actions/runs/1" },
      { ...failed, id: 2, conclusion: "startup_failure", htmlUrl: "https://github.com/o/r/actions/runs/2" },
    ];
    const plan = planAlarm({ ...input, runs });

    assert.match(plan.kind === "open" ? plan.body : "", /runs\/1\b.*runs\/2\b/s);
  });

  const cron = { path: ".github/workflows/factory-queue.yml", state: "active", lastScheduledRunAt: "2026-12-09T11:45:00Z" };

  test("stays quiet while each watched cron ran in the last 24 hours", () => {
    assert.deepEqual(planAlarm({ ...input, runs: [], crons: [cron] }), { kind: "none" });
  });

  test("alarms when a watched cron has not run for 24 hours, has never run, or is disabled", () => {
    const crons = [
      { ...cron, lastScheduledRunAt: "2026-12-08T11:59:00Z" },
      { ...cron, path: ".github/workflows/factory-b.yml", lastScheduledRunAt: undefined },
      { ...cron, path: ".github/workflows/factory-c.yml", state: "disabled_inactivity" },
    ];
    const plan = planAlarm({ ...input, runs: [], crons });

    assert.match(
      plan.kind === "open" ? plan.body : "",
      /factory-queue\.yml.*last scheduled run 2026-12-08T11:59:00Z.*factory-b\.yml.*never.*factory-c\.yml.*disabled_inactivity/s,
    );
  });
});

describe("scheduledWorkflows", () => {
  test("lists the factory workflows with a schedule trigger, but not the sweep (it cannot watch itself)", () => {
    const files = [
      { path: ".github/workflows/factory-queue.yml", text: "on:\n  schedule:\n    - cron: '*/15 * * * *'\n" },
      { path: ".github/workflows/factory-sweep.yml", text: "on:\n  schedule:\n    - cron: '0 6 * * *'\n" },
      { path: ".github/workflows/factory-implement.yml", text: "on:\n  issues:\n    types: [labeled]\n# schedule: not here\n" },
    ];

    assert.deepEqual(scheduledWorkflows(files, ".github/workflows/factory-sweep.yml"), [".github/workflows/factory-queue.yml"]);
  });
});
