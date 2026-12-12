// The review task's decisions (docs/factory/spec.md §5 "Review (in-repo PRs)", §7 step 15): pure functions, no
// I/O. scripts/factory/review-step.ts reads GitHub and git and carries these out.

import { gate, marker } from "./decisions.ts";
import type { MutationResult, Survivor } from "./mutation.ts";
import { parseChildHeader } from "./queue.ts";

/** The list at the end of docs/standards.md: rules still to build, not rules to cite. */
const NOT_A_RULE = "Checks to build";

/** The rules a review may cite: every `##` heading of docs/standards.md, one rule each (AGENTS.md "Standards"). */
export function standardsRules(standards: string): string[] {
  return standards
    .split(/\r?\n/)
    .flatMap((line) => {
      // Greedy, then trimmed: a lazy group before \s*$ backtracks (Sonar S8786).
      const heading = /^## (.+)$/.exec(line)?.[1]?.trimEnd();
      return heading === undefined || heading === "" ? [] : [heading];
    })
    .filter((heading) => heading !== NOT_A_RULE);
}

/** Spec §5: at most 30 findings per review; the other limits keep the verdict under GitHub's 65536-character body. */
export const MAX_FINDINGS = 30;
const MAX_SECTION = 3000;
const MAX_FINDING_TEXT = 1000;
const MAX_RULES_MISSING = 10;
const MAX_RULE_MISSING_TEXT = 300;
/** A finding that breaks no written rule; its text goes under "rules wanted and not found" if one should exist. */
export const NO_RULE = "none";
/** The verdict's fixed headings (spec §5), in order, each a required text in the answer. */
export const HEADINGS = [
  { key: "spec", title: "Spec" },
  { key: "standards", title: "Standards" },
  { key: "tests", title: "Tests" },
  { key: "risk", title: "Risk" },
] as const;

const text = (maxLength: number): object => ({ type: "string", maxLength });

/**
 * The answer's JSON Schema (spec §5 Review), passed to the CLI as --json-schema. Built from the base branch's
 * standards so `rule` is a closed enum: a finding cites a real heading, or says it breaks none.
 */
export function reviewSchema(rules: readonly string[]): object {
  return {
    description: "Spec §5 review: the verdict on a pull request.",
    type: "object",
    properties: {
      verdict: { type: "string", enum: ["pass", "fail"], description: "fail: the PR should not merge as it stands" },
      ...Object.fromEntries(HEADINGS.map((h) => [h.key, { ...text(MAX_SECTION), description: `The verdict's ${h.title} section` }])),
      findings: {
        type: "array",
        maxItems: MAX_FINDINGS,
        items: {
          type: "object",
          properties: {
            path: { type: "string", description: "Repository-relative path, / separated" },
            line: { type: "integer", minimum: 1, description: "Line in the PR's head version of the file" },
            rule: { type: "string", enum: [...rules, NO_RULE], description: "The docs/standards.md heading it breaks" },
            text: text(MAX_FINDING_TEXT),
          },
          required: ["path", "line", "rule", "text"],
          additionalProperties: false,
        },
      },
      rules_missing: { type: "array", maxItems: MAX_RULES_MISSING, items: text(MAX_RULE_MISSING_TEXT), description: "Rules wanted and not found" },
    },
    required: ["verdict", ...HEADINGS.map((h) => h.key), "findings", "rules_missing"],
    additionalProperties: false,
  };
}

/**
 * Spec §5 inputs: the issue the PR body names with a GitHub closing keyword (`Closes #n`), else undefined (no
 * spec). The first one wins; keywords as GitHub reads them (close, fix, resolve and their forms), any case.
 */
export function linkedIssue(prBody: string): number | undefined {
  const match = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+#(\d+)\b/i.exec(prBody);
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

/** The linked issue as read from the API, with every editor of its body and title (null: GitHub names none). */
export interface LinkedIssue {
  authorId: number;
  title: string;
  body: string;
  isPullRequest: boolean;
  editorIds: (number | null)[];
  /** False when the issue has more label and title events than one read returns: earlier renames are unseen. */
  historyComplete: boolean;
  /** The spec its lines say it is part of (`Part of #n`), when it opens with a spec's child lines. */
  parent?: LinkedIssue | undefined;
}

/** Why an issue's text cannot be trusted with no label to approve it; undefined when `ids` alone wrote and edited it. */
function distrust(issueNumber: number, issue: LinkedIssue, ids: string): string | undefined {
  if (!gate(issue.authorId, ids).go) {
    return `issue #${issueNumber} was written by user ${issue.authorId}, who is not in FACTORY_TRUSTED_IDS`;
  }
  if (!issue.historyComplete) {
    return `issue #${issueNumber} has more label and title events than the factory reads (100), so its editors are unknown`;
  }
  const outsider = issue.editorIds.find((id) => id === null || !gate(id, ids).go);
  if (outsider !== undefined) {
    const who = outsider === null ? "an unknown user" : `user ${outsider}`;
    return `issue #${issueNumber} was edited by ${who}, who is not in FACTORY_TRUSTED_IDS`;
  }
  return undefined;
}

/**
 * Spec §6 item 3: the spec input file. The linked issue carries no trigger label to approve its text, so its text
 * reaches the agent only when a trusted person wrote it and every edit was a trusted person's; else "No spec".
 * One exception (#158): a child the App filed from a spec (decompose.ts childIssue), when that spec passes the same
 * rule and only the App or trusted people edited the child.
 */
export function specFile(issueNumber: number | undefined, issue: LinkedIssue | undefined, trustedIds: string, appBotId = ""): string {
  if (issueNumber === undefined) {
    return "No spec: the PR body names no issue with a closing keyword (`Closes #n`).\n";
  }
  if (issue === undefined) {
    return `No spec: there is no issue #${issueNumber}.\n`;
  }
  if (issue.isPullRequest) {
    return `No spec: #${issueNumber} is a pull request, not an issue.\n`;
  }
  const spec = parseChildHeader(issue.body)?.spec;
  const filedByApp = appBotId.trim() !== "" && issue.authorId === Number(appBotId.trim());
  if (!filedByApp || spec === undefined || issue.parent === undefined) {
    return render(issueNumber, issue, distrust(issueNumber, issue, trustedIds));
  }
  const parentProblem = distrust(spec, issue.parent, trustedIds);
  return render(
    issueNumber,
    issue,
    parentProblem === undefined
      ? distrust(issueNumber, issue, `${trustedIds},${appBotId}`)
      : `issue #${issueNumber} is part of #${spec}, and ${parentProblem}`,
  );
}

const render = (issueNumber: number, issue: LinkedIssue, problem: string | undefined): string =>
  problem === undefined ? `# ${issue.title} (#${issueNumber})\n\n${issue.body}\n` : `No spec: ${problem}.\n`;

export interface Finding {
  path: string;
  line: number;
  rule: string;
  text: string;
}

/** The answer reviewSchema() describes. */
export interface ReviewAnswer {
  verdict: "pass" | "fail";
  spec: string;
  standards: string;
  tests: string;
  risk: string;
  findings: Finding[];
  rules_missing: string[];
}

/** The body of POST /repos/{repo}/pulls/{n}/reviews. */
export interface ReviewRequest {
  commit_id: string;
  /** Spec §6 item 5: closed to COMMENT, so the App never approves or requests changes. */
  event: "COMMENT";
  body: string;
  comments: { path: string; line: number; side: "RIGHT"; body: string }[];
}

export interface ReviewContext {
  /** The head the review is about: after any fix commits, recomputed from git, never from the answer. */
  headSha: string;
  runUrl: string;
  /** `git log --oneline` lines of the fix commits pushed by this run. */
  fixCommits: string[];
  /** Mutation on the diff (spec §4, #35): its section and inline comments; absent, no section. */
  mutation?: MutationResult;
}

/**
 * Spec §5 outputs: one review on the PR. Its body is the verdict under the fixed headings, listing every finding;
 * findings on a line inside a hunk of `diff` (three-dot, base...head) are also inline comments. GitHub refuses a
 * review with a comment outside the diff, so the others stay in the body only.
 */
export function planReview(answer: ReviewAnswer, diff: string, context: ReviewContext): ReviewRequest {
  const hunks = newLineRanges(diff);
  const inHunk = (path: string, line: number): boolean =>
    (hunks.get(path) ?? []).some(([first, last]) => line >= first && line <= last);
  const list = (items: string[]): string => (items.length === 0 ? "None." : items.map((item) => `- ${item}`).join("\n"));
  const mutation =
    context.mutation === undefined
      ? { lines: [], comments: [] }
      : mutationSection(context.mutation, context.headSha, inHunk);
  const findings = answer.findings.map(
    (f) => `\`${f.path}:${f.line}\` (${f.rule}${inHunk(f.path, f.line) ? ", inline" : ""}): ${f.text}`,
  );
  const verdict = [
    `## Factory review: ${answer.verdict}`,
    "",
    ...HEADINGS.flatMap((h) => [`### ${h.title}`, "", answer[h.key], ""]),
    "### Findings",
    "",
    list(findings),
    "",
    ...mutation.lines,
    "### Rules wanted and not found",
    "",
    list(answer.rules_missing),
    "",
    "### Fix commits",
    "",
    list(context.fixCommits),
    "",
    `Run: ${context.runUrl}`,
    "",
  ].join("\n");
  return {
    commit_id: context.headSha,
    event: "COMMENT",
    // The marker is the code's own; every other "<!--" came from the agent or a commit subject.
    body: `${marker("review", "verdict")}\n${defuse(verdict)}`,
    comments: [
      ...answer.findings.filter((f) => inHunk(f.path, f.line)).map((f) => ({ path: f.path, line: f.line, body: `**${f.rule}**: ${f.text}` })),
      ...mutation.comments,
    ].map((c) => ({ ...c, side: "RIGHT", body: defuse(c.body) })),
  };
}

/** Mutation list lines per kind in the body (the verdict stays under GitHub's 65536 characters), and inline comments. */
const MAX_MUTATION_LISTED = 50;
const MAX_MUTATION_INLINE = 30;
const MAX_REPLACEMENT = 200;

const short = (sha: string): string => sha.slice(0, 7);
const clip = (text: string): string => (text.length > MAX_REPLACEMENT ? `${text.slice(0, MAX_REPLACEMENT)}…` : text);
const capped = (items: string[]): string[] =>
  items.length > MAX_MUTATION_LISTED
    ? [...items.slice(0, MAX_MUTATION_LISTED), `- … and ${items.length - MAX_MUTATION_LISTED} more (the run's mutation-report artifact has all)`]
    : items;

/**
 * The verdict's Mutation section and its inline comments (spec §4: survivors posted by review as comments, #35). A
 * survivor is inline only on a line of a hunk of the commit the review is on, which is the mutated one unless fix
 * commits came after it.
 */
function mutationSection(
  result: MutationResult,
  reviewedSha: string,
  inHunk: (path: string, line: number) => boolean,
): { lines: string[]; comments: { path: string; line: number; body: string }[] } {
  if ("missing" in result) {
    return { lines: ["### Mutation", "", `No result: ${result.missing}.`, ""], comments: [] };
  }
  const { summary } = result;
  const sameCode = summary.head === reviewedSha;
  const inline = (s: Survivor): boolean => sameCode && inHunk(s.path, s.line);
  const runs = summary.runs.map((r) => `${r.project} ${r.outcome} (${r.detail})`).join("; ");
  return {
    lines: [
      "### Mutation",
      "",
      `Stryker.NET on the diff since \`${short(summary.base)}\`, at \`${short(summary.head)}\`: ${summary.survivors.length} surviving mutant(s), ${summary.notMutated.length} file(s) not fully mutated. Runs: ${runs === "" ? "none (no C# change a unit-test project covers)" : runs}.`,
      ...(sameCode ? [] : ["", `The fix commits came after this run: line numbers are those of \`${short(summary.head)}\`.`]),
      ...(summary.survivors.length === 0
        ? []
        : [
            "",
            "Surviving mutants (the tests ran and none failed):",
            "",
            ...capped(summary.survivors.map((s) => `- \`${s.path}:${s.line}\`${inline(s) ? " (inline)" : ""}: ${s.mutator}, \`${clip(s.replacement)}\``)),
          ]),
      ...(summary.notMutated.length === 0
        ? []
        : ["", "Files not fully mutated:", "", ...capped(summary.notMutated.map((n) => `- \`${n.path}\`: ${n.reason}`))]),
      "",
    ],
    comments: summary.survivors
      .filter(inline)
      .slice(0, MAX_MUTATION_INLINE)
      .map((s) => ({
        path: s.path,
        line: s.line,
        body: `**Mutation**: surviving mutant (${s.mutator}): \`${clip(s.replacement)}\`. The tests ran and none failed: an assertion is missing or too weak.`,
      })),
  };
}

/** No HTML comment from the agent survives: it could hide text or forge a `<!-- factory:` marker. */
function defuse(text: string): string {
  return text.replaceAll("<!--", "&lt;!--");
}

/** Per new path, the [first, last] new-file line ranges of each hunk (`@@ -a,b +c,d @@`): the lines GitHub can comment on. */
function newLineRanges(diff: string): Map<string, [number, number][]> {
  const ranges = new Map<string, [number, number][]>();
  let path: string | undefined;
  for (const line of diff.split(/\r?\n/)) {
    if (line.startsWith("+++ ")) {
      path = line.startsWith("+++ b/") ? line.slice("+++ b/".length) : undefined;
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk !== null && path !== undefined) {
      const first = Number(hunk[1]);
      const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
      if (count > 0) {
        ranges.set(path, [...(ranges.get(path) ?? []), [first, first + count - 1]]);
      }
    }
  }
  return ranges;
}

export type ParsedAnswer = { ok: true; answer: ReviewAnswer } | { ok: false; reason: string };

const isText = (value: unknown, maxLength: number): value is string => typeof value === "string" && value.length <= maxLength;

/**
 * Spec §6 item 7: the post step reads output.json as data, so it checks it against reviewSchema() again before
 * acting on it (the CLI validated it, in the process the agent shared). Same limits as the schema.
 */
export function parseReviewAnswer(value: unknown, rules: readonly string[]): ParsedAnswer {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, reason: "the answer is not an object" };
  }
  const answer = value as Record<string, unknown>;
  const keys = new Set<string>(["verdict", ...HEADINGS.map((h) => h.key), "findings", "rules_missing"]);
  const extra = Object.keys(answer).find((key) => !keys.has(key));
  const cited = new Set([...rules, NO_RULE]);
  const isFinding = (f: unknown): boolean => {
    const { path, line, rule, text, ...rest } = (typeof f === "object" && f !== null ? f : {}) as Record<string, unknown>;
    return (
      typeof path === "string" &&
      Number.isInteger(line) &&
      (line as number) >= 1 &&
      typeof rule === "string" &&
      cited.has(rule) &&
      isText(text, MAX_FINDING_TEXT) &&
      Object.keys(rest).length === 0
    );
  };
  const findings = Array.isArray(answer["findings"]) ? (answer["findings"] as unknown[]) : undefined;
  const badFinding = findings?.findIndex((f) => !isFinding(f)) ?? -1;
  const missing = answer["rules_missing"];
  const wrongText = HEADINGS.map((h) => h.key).find((key) => !isText(answer[key], MAX_SECTION));
  // In order; the first failing check names the problem.
  const checks: [failed: boolean, reason: string][] = [
    [extra !== undefined, `unexpected key ${extra ?? ""}`],
    [answer["verdict"] !== "pass" && answer["verdict"] !== "fail", "verdict is not pass or fail"],
    [wrongText !== undefined, `${wrongText ?? ""} is not a string of at most ${MAX_SECTION} characters`],
    [findings === undefined || findings.length > MAX_FINDINGS, `findings is not a list of at most ${MAX_FINDINGS}`],
    [badFinding >= 0, `finding ${badFinding + 1} is not {path, line, rule, text} citing a standards heading or none`],
    [
      !(Array.isArray(missing) && missing.length <= MAX_RULES_MISSING && missing.every((m) => isText(m, MAX_RULE_MISSING_TEXT))),
      `rules_missing is not a list of at most ${MAX_RULES_MISSING} strings`,
    ],
  ];
  const failed = checks.find(([bad]) => bad);
  return failed === undefined ? { ok: true, answer: answer as unknown as ReviewAnswer } : { ok: false, reason: failed[1] };
}
