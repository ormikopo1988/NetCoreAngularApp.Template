import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { IssueSnapshot, Run } from "./decisions.ts";
import { readFileSync } from "node:fs";
import { candidatesFile, CATEGORIES, duplicateTargets, MAX_BATCH, MAX_FINDINGS, planExplore, planExploreBatch, planExploreRelease } from "./explore.ts";

const RUN_URL = "https://github.com/o/r/actions/runs/42";
const RUN: Run = { task: "explore", trustedIds: "4105189", botLogin: "app[bot]", runUrl: RUN_URL };
const release = { kind: "removeLabel", label: "agent:in-progress" };

describe("planExplore (spec §5 Explore: plan, validate, apply)", () => {
  test("an easy issue ends on ready with a findings comment, defused and marked as findings so implement reads it", () => {
    const answer = { issues: [{ number: 7, category: "easy", findings: "Holds: `Program.cs:12`. <!-- factory:x --> Fixes #3." }] };

    const plan = planExplore(answer, [7], [], RUN);

    assert.deepEqual(plan, {
      ok: true,
      issues: [
        {
          number: 7,
          actions: [
            {
              kind: "comment",
              body: `<!-- factory:explore:findings -->\nFactory explore findings: easy, ready to build.\n\nHolds: \`Program.cs:12\`. &lt;!-- factory:x --> Fixes issue 3.\n\nFactory explore run: ${RUN_URL}`,
            },
            release,
            { kind: "removeLabel", label: "needs-a-human" },
            { kind: "addLabel", label: "ready" },
          ],
        },
      ],
    });
  });

  test("a duplicate is closed with state_reason duplicate against the older issue, after a findings comment", () => {
    const answer = { issues: [{ number: 9, category: "duplicate", duplicate_of: 4, findings: "Same request as #4." }] };
    const target = { number: 4, id: 4004, open: true, isPullRequest: false, trustedAuthor: true };

    const plan = planExplore(answer, [9], [target], RUN);

    assert.deepEqual(plan, {
      ok: true,
      issues: [
        {
          number: 9,
          actions: [
            {
              kind: "comment",
              body: `<!-- factory:explore:findings -->\nDuplicate of #4\n\nFactory explore findings: duplicate.\n\nSame request as #4.\n\nFactory explore run: ${RUN_URL}`,
            },
            release,
            { kind: "removeLabel", label: "ready" },
            { kind: "removeLabel", label: "needs-a-human" },
            { kind: "closeAsDuplicate", duplicateIssueId: 4004 },
          ],
        },
      ],
    });
  });

  test("an invalid plan is refused whole: no issue of the batch is sorted, each ends agent:blocked with the reason", () => {
    const answer = {
      issues: [
        { number: 5, category: "easy", findings: "Fine." },
        { number: 6, category: "duplicate", findings: "Same as #9.", duplicate_of: 9 },
      ],
    };
    const target = { number: 9, id: 9009, open: true, isPullRequest: false, trustedAuthor: true };

    const plan = planExplore(answer, [5, 6], [target], RUN);

    const refused = (number: number) => ({
      number,
      actions: [
        release,
        { kind: "addLabel", label: "agent:blocked" },
        {
          kind: "comment",
          body: `<!-- factory:explore:blocked -->\nFactory explore refused the agent's plan for this batch (#5, #6) and applied none of it: #6 is a duplicate of #9, which is not older. Re-apply agent:explore to retry. ${RUN_URL}`,
        },
      ],
    });
    assert.deepEqual(plan, { ok: false, reason: "#6 is a duplicate of #9, which is not older", issues: [refused(5), refused(6)] });
  });

  test("refuses each kind of invalid plan, naming the first problem", () => {
    const item = (fields: object) => ({ number: 6, category: "easy", findings: "f", ...fields });
    const target = (fields: object) => ({ number: 2, id: 2002, open: true, isPullRequest: false, trustedAuthor: true, ...fields });
    const cases: [answer: unknown, targets: object[], reason: string][] = [
      [[], [], "the answer is not an object with only an issues list"],
      [{ issues: [], extra: 1 }, [], "the answer is not an object with only an issues list"],
      [{ issues: [item({ category: "maybe" })] }, [], "entry 1 is not a valid issue entry"],
      [{ issues: [item({ findings: "" })] }, [], "entry 1 is not a valid issue entry"],
      [{ issues: [item({ findings: "x".repeat(4001) })] }, [], "entry 1 is not a valid issue entry"],
      [{ issues: [item({ note: "x" })] }, [], "entry 1 is not a valid issue entry"],
      [{ issues: [item({ number: 6.5 })] }, [], "entry 1 is not a valid issue entry"],
      [{ issues: [item({}), item({})] }, [], "#6 is in the plan more than once"],
      [{ issues: [item({ number: 8 })] }, [], "#8 is not in the batch (#6)"],
      [{ issues: [] }, [], "#6 is missing from the plan"],
      [{ issues: [item({ duplicate_of: 2 })] }, [target({})], "#6 names duplicate_of but is not a duplicate"],
      [{ issues: [item({ category: "duplicate" })] }, [], "#6 is a duplicate of no issue"],
      [{ issues: [item({ category: "duplicate", duplicate_of: 2 })] }, [], "#6 is a duplicate of #2, which does not exist"],
      [{ issues: [item({ category: "duplicate", duplicate_of: 2 })] }, [target({ open: false })], "#6 is a duplicate of #2, which is closed"],
      [
        { issues: [item({ category: "duplicate", duplicate_of: 2 })] },
        [target({ isPullRequest: true })],
        "#6 is a duplicate of #2, which is a pull request",
      ],
      [
        { issues: [item({ category: "duplicate", duplicate_of: 2 })] },
        [target({ trustedAuthor: false })],
        "#6 is a duplicate of #2, which no trusted person wrote and which is not in the batch",
      ],
    ];

    assert.deepEqual(
      cases.map(([answer, targets]) => {
        const plan = planExplore(answer, [6], targets as never, RUN);
        return plan.ok ? "accepted" : plan.reason;
      }),
      cases.map(([, , reason]) => reason),
    );
  });

  test("closes against the oldest: a duplicate of an issue the same plan closes as a duplicate is refused", () => {
    const answer = {
      issues: [
        { number: 3, category: "duplicate", duplicate_of: 1, findings: "f" },
        { number: 5, category: "duplicate", duplicate_of: 3, findings: "f" },
      ],
    };
    const targets = [
      { number: 1, id: 1001, open: true, isPullRequest: false, trustedAuthor: true },
      { number: 3, id: 3003, open: true, isPullRequest: false, trustedAuthor: true },
    ];

    const plan = planExplore(answer, [3, 5], targets, RUN);

    assert.equal(plan.ok ? "accepted" : plan.reason, "#5 is a duplicate of #3, which this plan closes as a duplicate of #1");
  });

  test("an outsider's issue in the batch may be the older one a duplicate closes against", () => {
    const answer = {
      issues: [
        { number: 3, category: "needs-human", findings: "f" },
        { number: 5, category: "duplicate", duplicate_of: 3, findings: "f" },
      ],
    };
    const target = { number: 3, id: 3003, open: true, isPullRequest: false, trustedAuthor: false };

    assert.equal(planExplore(answer, [3, 5], [target], RUN).ok, true);
  });

  test("a re-run takes off the label an earlier run sorted the issue to (spec §5 Explore human re-entry)", () => {
    const plan = planExplore(
      {
        issues: [
          { number: 5, category: "easy", findings: "f" },
          { number: 6, category: "needs-human", findings: "f" },
        ],
      },
      [5, 6],
      [],
      RUN,
    );

    assert.deepEqual(
      plan.issues.map((issue) => issue.actions.slice(1)),
      [
        [release, { kind: "removeLabel", label: "needs-a-human" }, { kind: "addLabel", label: "ready" }],
        [release, { kind: "removeLabel", label: "ready" }, { kind: "addLabel", label: "needs-a-human" }],
      ],
    );
  });

  test("the code's limits are explore.schema.json's", () => {
    const schema = JSON.parse(readFileSync(new URL("schemas/explore.schema.json", import.meta.url), "utf8")) as {
      properties: { issues: { maxItems: number; items: { properties: { category: { enum: string[] }; findings: { maxLength: number } } } } };
    };
    const { issues } = schema.properties;

    assert.deepEqual(
      [issues.maxItems, issues.items.properties.findings.maxLength, issues.items.properties.category.enum],
      [MAX_BATCH, MAX_FINDINGS, [...CATEGORIES]],
    );
  });

  test("needs-human and not-a-bug both end on needs-a-human with the findings", () => {
    const answer = {
      issues: [
        { number: 5, category: "needs-human", findings: "Needs .github changed." },
        { number: 6, category: "not-a-bug", findings: "Already returns 404: `Controller.cs:30`." },
      ],
    };

    const plan = planExplore(answer, [5, 6], [], RUN);

    assert.deepEqual(plan, {
      ok: true,
      issues: [
        {
          number: 5,
          actions: [
            {
              kind: "comment",
              body: `<!-- factory:explore:findings -->\nFactory explore findings: needs a human decision.\n\nNeeds .github changed.\n\nFactory explore run: ${RUN_URL}`,
            },
            release,
            { kind: "removeLabel", label: "ready" },
            { kind: "addLabel", label: "needs-a-human" },
          ],
        },
        {
          number: 6,
          actions: [
            {
              kind: "comment",
              body: `<!-- factory:explore:findings -->\nFactory explore findings: not a bug, the claims do not hold.\n\nAlready returns 404: \`Controller.cs:30\`.\n\nFactory explore run: ${RUN_URL}`,
            },
            release,
            { kind: "removeLabel", label: "ready" },
            { kind: "addLabel", label: "needs-a-human" },
          ],
        },
      ],
    });
  });
});

describe("duplicateTargets (the issues the token step reads before it validates)", () => {
  test("names every duplicate_of in the answer once, and nothing for an answer of the wrong shape", () => {
    const answer = {
      issues: [
        { number: 5, category: "duplicate", duplicate_of: 2, findings: "f" },
        { number: 6, category: "duplicate", duplicate_of: 2, findings: "f" },
        { number: 7, category: "easy", findings: "f" },
        { number: 8, category: "duplicate", duplicate_of: 3, findings: "f" },
      ],
    };

    assert.deepEqual(duplicateTargets(answer), [2, 3]);
    assert.deepEqual(duplicateTargets({ issues: "no" }), []);
    assert.deepEqual(duplicateTargets([{ duplicate_of: 2 }]), []);
  });
});

describe("planExploreBatch (spec §5 Explore: a batch of every open agent:explore issue)", () => {
  const snapshot = (fields: Partial<IssueSnapshot> = {}): IssueSnapshot => ({
    labels: ["agent:explore"],
    comments: [],
    labeledAt: "2026-12-10T10:00:00Z",
    labeledBy: 4105189,
    edits: [],
    ...fields,
  });
  const claimComment = (n: number) => ({
    kind: "comment",
    body: `<!-- factory:explore -->\nFactory explore run ${n} of 2 claimed this issue: ${RUN_URL}`,
  });

  test("claims each labelled issue, oldest first, as its own run 1 of 2", () => {
    const decisions = planExploreBatch(
      [
        { number: 9, snapshot: snapshot() },
        { number: 4, snapshot: snapshot() },
      ],
      RUN,
    );

    assert.deepEqual(
      decisions.map((d) => [d.number, d.decision.outcome]),
      [
        [4, "claim"],
        [9, "claim"],
      ],
    );
    assert.deepEqual(decisions[0]?.decision.actions, [
      { kind: "addLabel", label: "agent:in-progress" },
      { kind: "removeLabel", label: "agent:explore" },
      claimComment(1),
    ]);
  });

  test("the 3rd label ends on needs-a-human, counting only the App's explore markers", () => {
    const earlier = [1, 2].map((n) => ({ author: "app[bot]", body: `<!-- factory:explore -->\nrun ${n}` }));
    const findings = { author: "app[bot]", body: "Factory explore findings: easy, ready to build." };
    const forged = { author: "someone", body: "<!-- factory:explore -->" };

    const [third] = planExploreBatch([{ number: 4, snapshot: snapshot({ comments: [...earlier, findings, forged] }) }], RUN);

    assert.equal(third?.decision.outcome, "cap");
    assert.deepEqual(third?.decision.actions.slice(0, 2), [
      { kind: "removeLabel", label: "agent:explore" },
      { kind: "addLabel", label: "needs-a-human" },
    ]);
    assert.match((third?.decision.actions[2] as { body: string }).body, /^Factory explore stopped: this issue already had 2 explore runs/m);
  });

  test("refuses an issue whose agent:explore label someone outside FACTORY_TRUSTED_IDS applied (spec §6 item 2)", () => {
    const [byOutsider, unknown] = planExploreBatch(
      [
        { number: 4, snapshot: snapshot({ labeledBy: 999 }) },
        { number: 5, snapshot: snapshot({ labeledBy: null }) },
      ],
      RUN,
    );

    assert.deepEqual(
      [byOutsider?.decision.outcome, byOutsider?.decision.reason, unknown?.decision.reason],
      ["refuse", "agent:explore applied by user 999, who is not trusted", "agent:explore applied by an unknown user, who is not trusted"],
    );
    assert.deepEqual(byOutsider?.decision.actions, [
      { kind: "removeLabel", label: "agent:explore" },
      { kind: "addLabel", label: "needs-a-human" },
      {
        kind: "comment",
        body: `<!-- factory:explore:refused -->\nFactory explore refused: agent:explore was applied by user 999, who is not trusted. A trusted person reads the text and re-applies agent:explore to run: ${RUN_URL}`,
      },
    ]);
  });

  test("skips issues another run holds, and claims at most 10: the rest wait for the next agent:explore label", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ number: i + 1, snapshot: snapshot() }));
    many[0] = { number: 1, snapshot: snapshot({ labels: ["agent:explore", "agent:in-progress"] }) };

    const decisions = planExploreBatch(many, RUN);

    assert.deepEqual(
      decisions.filter((d) => d.decision.outcome === "claim").map((d) => d.number),
      [2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    );
    assert.deepEqual(decisions.at(-1)?.decision, { outcome: "skip", reason: "the batch is full (10 issues)", actions: [] });
  });
});

describe("planExploreRelease (spec §5: release the claim whatever happened)", () => {
  test("leaves an issue the plan already moved off agent:in-progress alone", () => {
    assert.deepEqual(planExploreRelease("failure", RUN, ["ready"]), []);
  });

  test("an issue still claimed after a failed or cancelled run ends agent:blocked with a retry comment", () => {
    assert.deepEqual(planExploreRelease("cancelled", RUN, ["agent:in-progress"]), [
      release,
      { kind: "addLabel", label: "agent:blocked" },
      {
        kind: "comment",
        body: `<!-- factory:explore:blocked -->\nFactory explore run ended: cancelled. See ${RUN_URL}; re-apply agent:explore to retry.`,
      },
    ]);
  });
});

describe("candidatesFile (open-issues.md: the duplicate candidates the agent reads)", () => {
  test("opens with an index of every candidate, oldest first, so a partial read still sees them all; bodies follow", () => {
    const file = candidatesFile([
      { number: 31, title: "Month-1 measurement", body: "Measure." },
      { number: 123, title: "Link docs/running.md from the README", body: "x".repeat(3005) },
    ]);

    assert.equal(
      file,
      [
        "# Duplicate candidates: 2 open issues trusted people wrote, oldest first",
        "",
        "- #31 Month-1 measurement",
        "- #123 Link docs/running.md from the README",
        "",
        "---",
        "",
        "# Month-1 measurement (#31)",
        "",
        "Measure.",
        "",
        "---",
        "",
        "# Link docs/running.md from the README (#123)",
        "",
        `${"x".repeat(3000)}`,
        "",
        "(cut at 3000 characters)",
        "",
      ].join("\n"),
    );
  });

  test("says so when there is no other open issue", () => {
    assert.equal(candidatesFile([]), "No other open issues.\n");
  });
});
