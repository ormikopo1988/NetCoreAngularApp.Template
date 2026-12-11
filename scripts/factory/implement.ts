// The implement task's decisions (docs/factory/spec.md §5 "Implement", §7 step 16): pure functions, no I/O.
// scripts/factory/implement-step.ts reads GitHub and git and carries these out.

import { BLOCKED, IN_PROGRESS, marker, planRelease, trigger, type Action, type JobStatus, type Run } from "./decisions.ts";

/** The body of POST /repos/{repo}/pulls. */
export interface PullRequestRequest {
  title: string;
  head: string;
  base: string;
  /** Spec §5: always a draft; review marks it ready after a valid verdict. */
  draft: true;
  body: string;
}

/**
 * Spec §5 outputs: the draft PR for the run's branch. `Closes #n` comes first and is the code's own, so review's
 * linkedIssue() finds this issue; the agent's summary follows, defused.
 */
export function pullRequest(
  issue: { number: number; title: string },
  summary: string,
  base: string,
  head: string,
  runUrl: string,
): PullRequestRequest {
  return {
    title: issue.title,
    head,
    base,
    draft: true,
    body: `Closes #${issue.number}\n\n${defuse(summary.trim())}\n\nFactory implement run: ${runUrl}\n`,
  };
}

/** A GitHub closing keyword (close, fix, resolve and their forms) and its separator. */
const CLOSING_KEYWORD = String.raw`\b(close[sd]?|fix(?:e[sd])?|resolve[sd]?)(:?\s+)`;
/** ... then `#n` or `owner/repo#n`. */
const CLOSING_NUMBER = new RegExp(String.raw`${CLOSING_KEYWORD}([\w.-]+\/[\w.-]+#|#)(\d+)\b`, "gi");
/** ... then an issue or PR URL. */
const CLOSING_URL = new RegExp(String.raw`${CLOSING_KEYWORD}https?:\/\/(\S+?\/(?:issues|pull)\/\d+)\b`, "gi");

/** An @mention (user or org/team) not inside a word, an e-mail address or a code span. */
const MENTION = /(^|[^\w`/.@])@([A-Za-z0-9][\w-]*(?:\/[\w.-]+)?)/g;

/**
 * Agent text in a PR body or comment: no HTML comment (it could hide text or forge a `<!-- factory:` marker),
 * no closing keyword that would close an issue other than the one the code names when the PR merges, and no
 * @mention that would ping someone (put in a code span).
 */
export function defuse(text: string): string {
  return text
    .replaceAll("<!--", "&lt;!--")
    .replace(MENTION, (_match, before: string, name: string) => `${before}\`@${name}\``)
    .replace(CLOSING_NUMBER, (_match, keyword: string, separator: string, reference: string, number: string) => {
      // `o/r#` becomes `o/r `, `#` becomes nothing: `o/r issue 13`, `issue 12`.
      const repo = reference.replace(/#$/, " ").trimStart();
      return `${keyword}${separator}${repo}issue ${number}`;
    })
    .replace(CLOSING_URL, (_match, keyword: string, separator: string, url: string) => `${keyword}${separator}${url} (link removed)`);
}

/** The answer scripts/factory/schemas/implement.schema.json describes. */
export interface ImplementAnswer {
  status: "done" | "blocked";
  summary: string;
  blocked_reason?: string;
}

/** implement.schema.json's maxLength for summary and blocked_reason. */
const MAX_TEXT = 2000;

export type ParsedAnswer = { ok: true; answer: ImplementAnswer } | { ok: false; reason: string };

/**
 * Spec §6 item 7: the token steps read output.json as data, so they check it against implement.schema.json again
 * (the CLI validated it, in the process the agent shared). Same limits as the schema.
 */
export function parseImplementAnswer(value: unknown): ParsedAnswer {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, reason: "the answer is not an object" };
  }
  const answer = value as Record<string, unknown>;
  const extra = Object.keys(answer).find((key) => !["status", "summary", "blocked_reason"].includes(key));
  const isText = (v: unknown): boolean => typeof v === "string" && v.length <= MAX_TEXT;
  // In order; the first failing check names the problem.
  const checks: [failed: boolean, reason: string][] = [
    [extra !== undefined, `unexpected key ${extra ?? ""}`],
    [answer["status"] !== "done" && answer["status"] !== "blocked", "status is not done or blocked"],
    [!isText(answer["summary"]), `summary is not a string of at most ${MAX_TEXT} characters`],
    [
      answer["blocked_reason"] !== undefined && !isText(answer["blocked_reason"]),
      `blocked_reason is not a string of at most ${MAX_TEXT} characters`,
    ],
  ];
  const failed = checks.find(([bad]) => bad);
  return failed === undefined ? { ok: true, answer: answer as unknown as ImplementAnswer } : { ok: false, reason: failed[1] };
}

/** What the run got to before the release step: the checked answer, and the PR if one was opened. */
export interface ImplementOutcome {
  answer?: ImplementAnswer;
  prNumber?: number;
}

/**
 * Spec §5 Implement: release the issue whatever happened (`retry`: agent:queued for a child the queue built). A blocked answer quotes the agent's reason; a failure
 * after the PR opened points at the PR, since re-labelling the issue would open a second one.
 */
export function planImplementRelease(status: JobStatus, run: Run, outcome: ImplementOutcome, retry: string = trigger(run.task)): Action[] {
  const blocked = (text: string): Action[] => [
    { kind: "removeLabel", label: IN_PROGRESS },
    { kind: "addLabel", label: BLOCKED },
    { kind: "comment", body: `${marker(run.task, "blocked")}\n${text}` },
  ];
  if (status !== "success" && outcome.prNumber !== undefined) {
    const pr = `#${outcome.prNumber}`;
    return blocked(
      `Factory ${run.task} run ended: ${status}, after opening ${pr}. See ${run.runUrl}. Apply ${trigger("review")} to ${pr} to start its review; re-applying ${retry} here would open a second PR.`,
    );
  }
  if (status === "success" && outcome.answer?.status === "blocked") {
    const reason = defuse(outcome.answer.blocked_reason ?? "none given")
      .split("\n")
      .map((line) => `> ${line}`)
      .join("\n");
    return blocked(
      `Factory ${run.task} run ended blocked: the agent made no change. Its reason:\n\n${reason}\n\nAnswer it in the issue (a comment, or an edit), then re-apply ${retry} to retry. ${run.runUrl}`,
    );
  }
  return planRelease(status, run, retry);
}
