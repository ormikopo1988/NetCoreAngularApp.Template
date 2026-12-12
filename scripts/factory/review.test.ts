import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { MutationSummary } from "./mutation.ts";
import { linkedIssue, parseReviewAnswer, planReview, reviewSchema, specFile, standardsRules, type ReviewAnswer } from "./review.ts";

const STANDARDS = `# Standards

Intro text.

## Inject the clock

Use TimeProvider.

## Errors travel as results

### A sub-heading is not a rule

## Checks to build

- a check
`;

describe("standardsRules", () => {
  test("names each ## heading of docs/standards.md as a rule, except the Checks to build list", () => {
    assert.deepEqual(standardsRules(STANDARDS), ["Inject the clock", "Errors travel as results"]);
  });

  test("reads CRLF files the same", () => {
    assert.deepEqual(standardsRules(STANDARDS.replaceAll("\n", "\r\n")), ["Inject the clock", "Errors travel as results"]);
  });
});

describe("reviewSchema", () => {
  const schema = reviewSchema(["Inject the clock", "Layer direction"]) as {
    required: string[];
    additionalProperties: boolean;
    properties: {
      verdict: { enum: string[] };
      findings: { maxItems: number; items: { required: string[]; properties: { rule: { enum: string[] } } } };
    };
  };

  test("asks for spec §5's verdict: pass or fail, a text per fixed heading, findings and rules missing", () => {
    assert.deepEqual(schema.required, ["verdict", "spec", "standards", "tests", "risk", "findings", "rules_missing"]);
    assert.deepEqual(schema.properties.verdict.enum, ["pass", "fail"]);
    assert.equal(schema.additionalProperties, false);
  });

  test("a finding cites a standards heading or none, and there are 30 findings at most", () => {
    assert.deepEqual(schema.properties.findings.items.properties.rule.enum, ["Inject the clock", "Layer direction", "none"]);
    assert.deepEqual(schema.properties.findings.items.required, ["path", "line", "rule", "text"]);
    assert.equal(schema.properties.findings.maxItems, 30);
  });
});

describe("linkedIssue", () => {
  test("reads the issue a closing keyword names, in any case", () => {
    assert.equal(linkedIssue("Adds paging.\n\nCloses #29"), 29);
    assert.equal(linkedIssue("fixes #7 and more"), 7);
    assert.equal(linkedIssue("RESOLVED #12"), 12);
  });

  test("takes the first when several are named", () => {
    assert.equal(linkedIssue("Closes #3, closes #4"), 3);
  });

  test("finds none in a bare mention, a look-alike word or an empty body: the review runs with no spec", () => {
    assert.equal(linkedIssue("See #29"), undefined);
    assert.equal(linkedIssue("Encloses #29"), undefined);
    assert.equal(linkedIssue(""), undefined);
  });
});

describe("specFile", () => {
  const issue = {
    authorId: 4105189,
    title: "Page the list",
    body: "Add paging.",
    isPullRequest: false,
    editorIds: [4105189],
    historyComplete: true,
  };

  test("gives the linked issue's title and body when trusted people wrote and edited it", () => {
    assert.equal(specFile(29, issue, "4105189"), "# Page the list (#29)\n\nAdd paging.\n");
  });

  test("says no spec when the PR names no issue", () => {
    assert.equal(specFile(undefined, undefined, "4105189"), "No spec: the PR body names no issue with a closing keyword (`Closes #n`).\n");
  });

  test("says no spec when the issue the PR names does not exist", () => {
    assert.equal(specFile(29, undefined, "4105189"), "No spec: there is no issue #29.\n");
  });

  test("says no spec, and why, when an outsider wrote or edited the issue (spec §6 item 3)", () => {
    assert.equal(
      specFile(29, { ...issue, authorId: 999 }, "4105189"),
      "No spec: issue #29 was written by user 999, who is not in FACTORY_TRUSTED_IDS.\n",
    );
    assert.equal(
      specFile(29, { ...issue, editorIds: [4105189, null] }, "4105189"),
      "No spec: issue #29 was edited by an unknown user, who is not in FACTORY_TRUSTED_IDS.\n",
    );
  });

  test("says no spec when the issue's edit history was not read to the end: an early outsider rename could hide there", () => {
    assert.equal(
      specFile(29, { ...issue, historyComplete: false }, "4105189"),
      "No spec: issue #29 has more label and title events than the factory reads (100), so its editors are unknown.\n",
    );
  });

  test("says no spec when the number names a pull request", () => {
    assert.equal(specFile(29, { ...issue, isPullRequest: true }, "4105189"), "No spec: #29 is a pull request, not an issue.\n");
  });

  describe("a spec's child, filed by the App (#158)", () => {
    const BOT = "77";
    const child = {
      ...issue,
      authorId: 77,
      body: "Part of #12\nPosition: 1 of 2\nDepends on: none\nShape: one endpoint\n\nAdd paging.",
      editorIds: [] as (number | null)[],
      parent: issue,
    };

    test("is the spec when a trusted person wrote the spec it is part of", () => {
      assert.equal(specFile(29, child, "4105189", BOT), `# Page the list (#29)\n\n${child.body}\n`);
      assert.match(specFile(29, { ...child, editorIds: [77, 4105189] }, "4105189", BOT), /^# Page the list/);
    });

    test("is not when an outsider edited it", () => {
      assert.equal(
        specFile(29, { ...child, editorIds: [999] }, "4105189", BOT),
        "No spec: issue #29 was edited by user 999, who is not in FACTORY_TRUSTED_IDS.\n",
      );
    });

    test("is not when an outsider wrote or edited the spec it is part of, or the App wrote that too", () => {
      const part = "No spec: issue #29 is part of #12, and issue #12 was";
      for (const [parent, why] of [
        [{ ...issue, authorId: 999 }, "written by user 999"],
        [{ ...issue, editorIds: [999] }, "edited by user 999"],
        [{ ...issue, authorId: 77 }, "written by user 77"],
      ] satisfies [typeof issue, string][]) {
        assert.equal(specFile(29, { ...child, parent }, "4105189", BOT), `${part} ${why}, who is not in FACTORY_TRUSTED_IDS.\n`);
      }
    });

    test("is not when the App's issue is no spec's child, such as its alarm, or the App's id is unset", () => {
      assert.equal(
        specFile(29, { ...child, body: "Factory sweep found:", parent: undefined }, "4105189", BOT),
        "No spec: issue #29 was written by user 77, who is not in FACTORY_TRUSTED_IDS.\n",
      );
      assert.match(specFile(29, child, "4105189", ""), /^No spec: issue #29 was written by user 77/);
    });
  });
});

describe("planReview", () => {
  // Hunks: src/A.cs new lines 10-13; docs/b.md new lines 1-2; c.txt deleted (no new lines).
  const DIFF = [
    "diff --git a/src/A.cs b/src/A.cs",
    "index 1111111..2222222 100644",
    "--- a/src/A.cs",
    "+++ b/src/A.cs",
    "@@ -10,3 +10,4 @@ class A",
    " context",
    "+var now = DateTime.UtcNow;",
    " context",
    " context",
    "diff --git a/docs/b.md b/docs/b.md",
    "new file mode 100644",
    "--- /dev/null",
    "+++ b/docs/b.md",
    "@@ -0,0 +1,2 @@",
    "+# B",
    "+text",
    "diff --git a/c.txt b/c.txt",
    "deleted file mode 100644",
    "--- a/c.txt",
    "+++ /dev/null",
    "@@ -1 +0,0 @@",
    "-gone",
    "",
  ].join("\n");

  const answer = (overrides: Partial<ReviewAnswer> = {}): ReviewAnswer => ({
    verdict: "fail",
    spec: "Does what #29 asks.",
    standards: "Breaks Inject the clock.",
    tests: "No test for the new branch.",
    risk: "Low.",
    findings: [
      { path: "src/A.cs", line: 11, rule: "Inject the clock", text: "Use TimeProvider." },
      { path: "src/A.cs", line: 40, rule: "none", text: "Outside the hunk." },
      { path: "c.txt", line: 1, rule: "none", text: "On a deleted file." },
    ],
    rules_missing: ["Name the clock field _timeProvider"],
    ...overrides,
  });
  const context = { headSha: "abc123", runUrl: "https://github.com/o/r/actions/runs/42", fixCommits: ["abc123 fix(review): inject the clock (#82)"] };

  test("posts a COMMENT review on the reviewed head: never an approval, whatever the verdict", () => {
    for (const verdict of ["pass", "fail"] as const) {
      const review = planReview(answer({ verdict }), DIFF, context);

      assert.equal(review.event, "COMMENT");
      assert.equal(review.commit_id, "abc123");
    }
  });

  test("comments inline only on lines inside the diff's hunks, citing the rule", () => {
    const review = planReview(answer(), DIFF, context);

    assert.deepEqual(review.comments, [{ path: "src/A.cs", line: 11, side: "RIGHT", body: "**Inject the clock**: Use TimeProvider." }]);
  });

  test("writes the verdict under spec §5's fixed headings, listing every finding with its rule", () => {
    const review = planReview(answer(), DIFF, context);

    assert.equal(
      review.body,
      [
        "<!-- factory:review:verdict -->",
        "## Factory review: fail",
        "",
        "### Spec",
        "",
        "Does what #29 asks.",
        "",
        "### Standards",
        "",
        "Breaks Inject the clock.",
        "",
        "### Tests",
        "",
        "No test for the new branch.",
        "",
        "### Risk",
        "",
        "Low.",
        "",
        "### Findings",
        "",
        "- `src/A.cs:11` (Inject the clock, inline): Use TimeProvider.",
        "- `src/A.cs:40` (none): Outside the hunk.",
        "- `c.txt:1` (none): On a deleted file.",
        "",
        "### Rules wanted and not found",
        "",
        "- Name the clock field _timeProvider",
        "",
        "### Fix commits",
        "",
        "- abc123 fix(review): inject the clock (#82)",
        "",
        "Run: https://github.com/o/r/actions/runs/42",
        "",
      ].join("\n"),
    );
  });

  test("says none under empty lists", () => {
    const review = planReview(answer({ verdict: "pass", findings: [], rules_missing: [] }), DIFF, { ...context, fixCommits: [] });

    assert.match(review.body, /### Findings\n\nNone\.\n\n### Rules wanted and not found\n\nNone\.\n\n### Fix commits\n\nNone\.\n/);
  });

  describe("with mutation on the diff (spec §4, #35)", () => {
    const summary: MutationSummary = {
      base: "base1234567",
      head: "abc123",
      survivors: [
        { path: "src/A.cs", line: 12, endLine: 12, mutator: "Equality mutation", replacement: "a != b" },
        { path: "src/D.cs", line: 7, endLine: 7, mutator: "Block removal mutation", replacement: "{}" },
      ],
      notMutated: [{ path: "src/P.cs", reason: "no unit-test project (tests/<project>.Tests.Unit) to mutate it with" }],
      runs: [{ project: "src/App.Domain", outcome: "ok", detail: "2 survivor(s)" }],
    };
    const noFindings = answer({ findings: [] });

    test("posts each survivor inside a hunk as an inline comment", () => {
      const review = planReview(noFindings, DIFF, { ...context, mutation: { summary } });

      assert.deepEqual(review.comments, [
        {
          path: "src/A.cs",
          line: 12,
          side: "RIGHT",
          body: "**Mutation**: surviving mutant (Equality mutation): `a != b`. The tests ran and none failed: an assertion is missing or too weak.",
        },
      ]);
    });

    test("lists every survivor and names the files it could not mutate under its own heading", () => {
      const review = planReview(noFindings, DIFF, { ...context, mutation: { summary } });

      assert.match(
        review.body,
        new RegExp(
          [
            "### Mutation",
            "",
            "Stryker.NET on the diff since `base123`, at `abc123`: 2 surviving mutant\\(s\\), 1 file\\(s\\) not fully mutated. Runs: src/App.Domain ok \\(2 survivor\\(s\\)\\).",
            "",
            "Surviving mutants \\(the tests ran and none failed\\):",
            "",
            "- `src/A.cs:12` \\(inline\\): Equality mutation, `a != b`",
            "- `src/D.cs:7`: Block removal mutation, `\\{\\}`",
            "",
            "Files not fully mutated:",
            "",
            "- `src/P.cs`: no unit-test project \\(tests/<project>.Tests.Unit\\) to mutate it with",
            "",
            "### Rules wanted and not found",
          ].join("\n"),
        ),
      );
    });

    test("keeps survivors out of inline comments when fix commits moved the code after the mutation run", () => {
      const review = planReview(noFindings, DIFF, { ...context, headSha: "fix999", mutation: { summary } });

      assert.deepEqual(review.comments, []);
      assert.match(review.body, /The fix commits came after this run: line numbers are those of `abc123`\./);
    });

    test("says why there is no result when the mutation job gave none", () => {
      const review = planReview(noFindings, DIFF, { ...context, mutation: { missing: "the mutation job failed" } });

      assert.match(review.body, /### Mutation\n\nNo result: the mutation job failed\.\n/);
    });
  });

  test("defuses HTML comments in the agent's text, so it cannot forge a factory marker", () => {
    const review = planReview(answer({ risk: "<!-- factory:review --> x" }), DIFF, context);

    assert.equal(review.body.match(/<!--/g)?.length, 1);
    assert.match(review.body, /&lt;!-- factory:review --> x/);
  });
});

describe("parseReviewAnswer", () => {
  const rules = ["Inject the clock"];
  const valid = {
    verdict: "pass",
    spec: "s",
    standards: "s",
    tests: "t",
    risk: "r",
    findings: [{ path: "a.cs", line: 3, rule: "Inject the clock", text: "x" }],
    rules_missing: [],
  };

  test("accepts an answer that matches the schema", () => {
    assert.deepEqual(parseReviewAnswer(valid, rules), { ok: true, answer: valid });
  });

  test("refuses what the schema refuses, saying what is wrong", () => {
    const cases: [unknown, string][] = [
      [{ ...valid, verdict: "approve" }, "verdict is not pass or fail"],
      [{ ...valid, extra: 1 }, "unexpected key extra"],
      [{ ...valid, risk: undefined }, "risk is not a string of at most 3000 characters"],
      [{ ...valid, findings: [{ ...valid.findings[0], rule: "Made up" }] }, "finding 1 is not {path, line, rule, text} citing a standards heading or none"],
      [{ ...valid, findings: [{ ...valid.findings[0], line: 0 }] }, "finding 1 is not {path, line, rule, text} citing a standards heading or none"],
      [{ ...valid, findings: Array.from({ length: 31 }, () => valid.findings[0]) }, "findings is not a list of at most 30"],
      [{ ...valid, rules_missing: [5] }, "rules_missing is not a list of at most 10 strings"],
      ["text", "the answer is not an object"],
    ];

    for (const [answer, reason] of cases) {
      assert.deepEqual(parseReviewAnswer(answer, rules), { ok: false, reason });
    }
  });
});
