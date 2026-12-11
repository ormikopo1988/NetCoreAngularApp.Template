import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Run } from "./decisions.ts";
import { defuse, parseImplementAnswer, planImplementRelease, pullRequest } from "./implement.ts";

const RUN_URL = "https://github.com/o/r/actions/runs/42";

describe("pullRequest (spec §5 Implement outputs)", () => {
  test("opens a draft from the run's branch: the issue title, Closes #n first, the agent's summary, the run link", () => {
    const pr = pullRequest({ number: 7, title: "Add a health page" }, "Added the page; ran test-unit.", "main", "agent/issue-7-42", RUN_URL);

    assert.deepEqual(pr, {
      title: "Add a health page",
      head: "agent/issue-7-42",
      base: "main",
      draft: true,
      body: `Closes #7\n\nAdded the page; ran test-unit.\n\nFactory implement run: ${RUN_URL}\n`,
    });
  });

  test("the agent's summary cannot close another issue, hide text in an HTML comment or forge a factory marker", () => {
    const summary =
      "Fixes #12, closes: o/r#13, Resolves https://github.com/o/r/issues/15. <!-- factory:implement --> See #14.";

    const { body } = pullRequest({ number: 7, title: "t" }, summary, "main", "b", RUN_URL);

    assert.equal(
      body,
      `Closes #7\n\nFixes issue 12, closes: o/r issue 13, Resolves github.com/o/r/issues/15 (link removed). &lt;!-- factory:implement --> See #14.\n\nFactory implement run: ${RUN_URL}\n`,
    );
  });
});

describe("defuse (agent text posted by the App)", () => {
  test("puts @mentions in code spans so they ping nobody; e-mail addresses and existing code spans stay as they are", () => {
    assert.equal(
      defuse("Ask @ormikopo1988 or @org/team; mail a@b.io; see `@types/node`. (@bot-1)"),
      "Ask `@ormikopo1988` or `@org/team`; mail a@b.io; see `@types/node`. (`@bot-1`)",
    );
  });
});

describe("parseImplementAnswer (spec §6 item 7: output.json re-checked before a token step acts on it)", () => {
  test("accepts a done answer and a blocked one with its reason", () => {
    assert.deepEqual(parseImplementAnswer({ status: "done", summary: "s" }), { ok: true, answer: { status: "done", summary: "s" } });
    assert.deepEqual(parseImplementAnswer({ status: "blocked", summary: "s", blocked_reason: "r" }), {
      ok: true,
      answer: { status: "blocked", summary: "s", blocked_reason: "r" },
    });
  });

  test("refuses what implement.schema.json refuses, naming the first problem", () => {
    const cases: [unknown, string][] = [
      [[], "the answer is not an object"],
      [{ status: "done", summary: "s", extra: 1 }, "unexpected key extra"],
      [{ status: "merged", summary: "s" }, "status is not done or blocked"],
      [{ status: "done", summary: "x".repeat(2001) }, "summary is not a string of at most 2000 characters"],
      [{ status: "blocked", summary: "s", blocked_reason: 3 }, "blocked_reason is not a string of at most 2000 characters"],
    ];

    assert.deepEqual(
      cases.map(([value]) => parseImplementAnswer(value)),
      cases.map(([, reason]) => ({ ok: false, reason })),
    );
  });
});

describe("planImplementRelease (spec §5 Implement labels moved)", () => {
  const RUN: Run = { task: "implement", trustedIds: "4105189", botLogin: "app[bot]", runUrl: RUN_URL };
  const release = { kind: "removeLabel", label: "agent:in-progress" };
  const blocked = { kind: "addLabel", label: "agent:blocked" };

  test("a run that opened its PR and handed it to review only takes the claim off", () => {
    assert.deepEqual(planImplementRelease("success", RUN, { answer: { status: "done", summary: "s" }, prNumber: 9 }), [release]);
  });

  test("a blocked answer marks the issue agent:blocked and quotes the agent's reason, defused", () => {
    const answer = { status: "blocked", summary: "s", blocked_reason: "Needs .github changed <!-- x -->" } as const;

    assert.deepEqual(planImplementRelease("success", RUN, { answer }), [
      release,
      blocked,
      {
        kind: "comment",
        body: `<!-- factory:implement:blocked -->
Factory implement run ended blocked: the agent made no change. Its reason:

> Needs .github changed &lt;!-- x -->

Answer it in the issue (a comment, or an edit), then re-apply agent:implement to retry. ${RUN_URL}`,
      },
    ]);
  });

  test("a run that failed before opening a PR says to re-apply agent:implement", () => {
    assert.deepEqual(planImplementRelease("failure", RUN, {}), [
      release,
      blocked,
      {
        kind: "comment",
        body: `<!-- factory:implement:blocked -->
Factory implement run ended: failure. See ${RUN_URL}; re-apply agent:implement to retry.`,
      },
    ]);
  });

  test("a queue child names agent:queued as the retry (spec §5 Decompose and queue: the retry stays counted)", () => {
    const failed = planImplementRelease("failure", RUN, {}, "agent:queued");
    const answer = { status: "blocked", summary: "s", blocked_reason: "r" } as const;
    const blockedAnswer = planImplementRelease("success", RUN, { answer }, "agent:queued");
    const afterPr = planImplementRelease("failure", RUN, { prNumber: 9 }, "agent:queued");

    assert.match(JSON.stringify(failed[2]), /re-apply agent:queued to retry/);
    assert.match(JSON.stringify(blockedAnswer[2]), /then re-apply agent:queued to retry/);
    assert.match(JSON.stringify(afterPr[2]), /re-applying agent:queued here would open a second PR/);
  });

  test("a run that failed after opening its PR says to label the PR agent:review, not the issue", () => {
    assert.deepEqual(planImplementRelease("cancelled", RUN, { answer: { status: "done", summary: "s" }, prNumber: 9 }), [
      release,
      blocked,
      {
        kind: "comment",
        body: `<!-- factory:implement:blocked -->
Factory implement run ended: cancelled, after opening #9. See ${RUN_URL}. Apply agent:review to #9 to start its review; re-applying agent:implement here would open a second PR.`,
      },
    ]);
  });
});
