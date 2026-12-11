// The retro task's decisions (docs/factory/spec.md §5 "Retro", §7 step 24): pure functions, no I/O.
// scripts/factory/retro-step.ts reads GitHub and git and carries these out.

import { agentComments, gate, LOOP_CAPS, marker, trigger, type Action, type JobStatus } from "./decisions.ts";
import { defuse, type PullRequestRequest } from "./implement.ts";

/** The merged pull request as read from the API when the run starts (not the event payload). */
export interface MergedPullRequest {
  number: number;
  merged: boolean;
  /** ISO 8601; undefined when not merged. */
  mergedAt: string | undefined;
  /** Who merged it (user id; null: unknown or not merged). */
  mergedById: number | null;
  authorId: number;
  labels: string[];
  headRef: string;
  /** The head branch is in this repository (not a fork). */
  headInRepo: boolean;
}

/** The one retro run being decided about. */
export interface RetroRun {
  /** FACTORY_TRUSTED_IDS: who may merge a PR that gets a retro (spec §6 item 2). */
  trustedIds: string;
  /** FACTORY_APP_BOT_ID: the App's bot, the author of factory PRs. */
  appBotId: string;
  /** The App's login, `<slug>[bot]`: only its marked comments count as retros. */
  botLogin: string;
  runUrl: string;
}

export interface RetroClaim {
  outcome: "claim" | "skip";
  reason: string;
  actions: Action[];
}

/** The label on every retro PR (spec §5 Retro outputs); a PR carrying it never gets a retro. */
export const RETRO_LABEL = "factory:retro";
/** The retro run's branch, `agent/retro-<source PR>-<run id>`: a retro PR whose label came off is still known by it. */
export const RETRO_BRANCH_PREFIX = "agent/retro-";
/**
 * Spec §5 Retro: month 1, every factory PR; then 1 in 5 by PR number. Month 1 ends one month after the first
 * factory PR merged (#90, 2026-12-09; decided by the owner 2026-12-11, #40), judged by the merge time.
 */
export const MONTH_ONE_ENDS = "2027-01-09T00:00:00Z";
export const SAMPLE_ONE_IN = 5;

/** Whether a PR merged at `mergedAt` gets a retro by the sampling rule. */
function sampled(number: number, mergedAt: string | undefined): boolean {
  return mergedAt !== undefined && Date.parse(mergedAt) < Date.parse(MONTH_ONE_ENDS) ? true : number % SAMPLE_ONE_IN === 0;
}

/**
 * Spec §5 Retro: retro this merged PR, or say why not. A skip writes nothing (no label moves on the source PR).
 * Only the App's PRs, merged by a trusted person (spec §6 item 2), never a retro PR, once per PR (loop cap 1).
 */
export function planRetroClaim(pr: MergedPullRequest, comments: readonly { author: string; body: string }[], run: RetroRun): RetroClaim {
  const skip = (reason: string): RetroClaim => ({ outcome: "skip", reason, actions: [] });
  const bot = run.appBotId.trim();
  if (!pr.merged) {
    return skip(`#${pr.number} was closed, not merged`);
  }
  if (!pr.headInRepo) {
    return skip(`#${pr.number} comes from a fork`);
  }
  if (bot === "" || pr.authorId !== Number(bot)) {
    return skip(`#${pr.number} was written by user ${pr.authorId}, not the App (FACTORY_APP_BOT_ID '${bot}')`);
  }
  if (pr.labels.includes(RETRO_LABEL) || pr.headRef.startsWith(RETRO_BRANCH_PREFIX)) {
    return skip(`#${pr.number} is a retro PR, and retro never retros itself`);
  }
  if (!sampled(pr.number, pr.mergedAt)) {
    return skip(`#${pr.number} merged after month 1 (${MONTH_ONE_ENDS}), when 1 in ${SAMPLE_ONE_IN} PRs by number gets a retro`);
  }
  if (pr.mergedById === null || !gate(pr.mergedById, run.trustedIds).go) {
    const merger = pr.mergedById === null ? "an unknown user" : "user " + String(pr.mergedById);
    return skip(`#${pr.number} was merged by ${merger}, who is not in FACTORY_TRUSTED_IDS`);
  }
  // This run's own claim (a re-run of its failed jobs) is not an earlier retro: it claims again, writing nothing.
  const claimBody = `${marker("retro")}\nFactory retro run claimed this merged pull request: ${run.runUrl}`;
  const retros = comments.filter((c) => c.author === run.botLogin && c.body.includes(marker("retro")));
  const own = retros.some((c) => c.body.trim() === claimBody);
  if (retros.some((c) => c.body.trim() !== claimBody)) {
    return skip(`#${pr.number} already had its retro (loop cap ${LOOP_CAPS.retro})`);
  }
  return {
    outcome: "claim",
    reason: own ? "retro 1 of 1, re-run of this run" : "retro 1 of 1",
    actions: own ? [] : [{ kind: "comment", body: claimBody }],
  };
}

/**
 * Spec §5 Retro outputs: a retro changes `docs/standards.md` (its rules and checks-to-build list) or `AGENTS.md`,
 * nothing else; spec §5 Needs first: never `.github/`. `retro-step.ts paths` runs it before the push, beside
 * guard.ts paths.
 */
export const RETRO_PATHS: readonly string[] = ["docs/standards.md", "AGENTS.md"];

/** The changed paths (repository-relative, `/`-separated) a retro may not change. */
export function outsideRetroPaths(changed: readonly string[]): string[] {
  return changed.filter((path) => !RETRO_PATHS.includes(path));
}

/** The answer scripts/factory/schemas/retro.schema.json describes. */
export interface RetroAnswer {
  /** proposed: commits change the standards or steering; none: nothing worth proposing (no commit needed). */
  status: "proposed" | "none";
  summary: string;
}

/** retro.schema.json's maxLength for summary. */
const MAX_TEXT = 2000;

export type ParsedRetroAnswer = { ok: true; answer: RetroAnswer } | { ok: false; reason: string };

/** Spec §6 item 7: output.json checked again in the token job, with the schema's limits. */
export function parseRetroAnswer(value: unknown): ParsedRetroAnswer {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, reason: "the answer is not an object" };
  }
  const answer = value as Record<string, unknown>;
  const extra = Object.keys(answer).find((key) => !["status", "summary"].includes(key));
  const summary = answer["summary"];
  // In order; the first failing check names the problem.
  const checks: [failed: boolean, reason: string][] = [
    [extra !== undefined, `unexpected key ${extra ?? ""}`],
    [answer["status"] !== "proposed" && answer["status"] !== "none", "status is not proposed or none"],
    [typeof summary !== "string" || summary.length > MAX_TEXT, `summary is not a string of at most ${MAX_TEXT} characters`],
  ];
  const failed = checks.find(([bad]) => bad);
  return failed === undefined ? { ok: true, answer: answer as unknown as RetroAnswer } : { ok: false, reason: failed[1] };
}

/**
 * Spec §5 Retro outputs: the draft PR for the run's branch. The title is the code's; the body names the source PR
 * with no closing keyword (merging a retro closes nothing), then the agent's summary, defused.
 */
export function retroPullRequest(source: number, summary: string, base: string, head: string, runUrl: string): PullRequestRequest {
  return {
    title: `docs: retro on #${source}`,
    head,
    base,
    draft: true,
    body: `Retro of #${source} (a merged factory PR).\n\n${defuse(summary.trim())}\n\nFactory retro run: ${runUrl}\n`,
  };
}

/** What the run got to before the release step: the checked answer, and the retro PR if one was opened. */
export interface RetroOutcome {
  answer?: RetroAnswer;
  prNumber?: number;
  /** The branch the run pushed, when it did: a re-run's push (never forced) is refused while it exists. */
  pushedBranch?: string;
}

/**
 * Spec §5 Retro: the run's result as one comment on the source PR; no label moves there. A failure cannot be retried
 * by a label (the retro's trigger is the merge), so the comment says to re-run the failed jobs: the claim then sees its
 * own run's comment and claims again (planRetroClaim).
 */
export function planRetroRelease(status: JobStatus, runUrl: string, outcome: RetroOutcome): Action[] {
  const comment = (kind: "done" | "blocked", text: string): Action[] => [{ kind: "comment", body: `${marker("retro", kind)}\n${text}` }];
  if (status !== "success") {
    const ended = `Factory retro run ended: ${status}`;
    if (outcome.prNumber !== undefined) {
      const pr = `#${outcome.prNumber}`;
      return comment("blocked", `${ended} after opening ${pr}. Apply ${trigger("review")} to ${pr} to start its review. See ${runUrl}.`);
    }
    const retry =
      outcome.pushedBranch === undefined
        ? "Re-run the failed jobs of that run to retry"
        : `It pushed ${outcome.pushedBranch} but opened no PR. Delete that branch, then re-run the failed jobs of that run to retry`;
    return comment(
      "blocked",
      `${ended}. See ${runUrl}. A merged PR gets one retro: ${retry}. A re-run reuses that run's workflow file, so a failure the workflow itself caused leaves this PR without a retro.`,
    );
  }
  if (outcome.answer?.status === "proposed" && outcome.prNumber !== undefined) {
    return comment("done", `Factory retro proposed #${outcome.prNumber} and handed it to review: ${runUrl}`);
  }
  const reason = defuse(outcome.answer?.summary ?? "none given")
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
  return comment("done", `Factory retro proposed nothing. Its reason:\n\n${reason}\n\n${runUrl}`);
}

/**
 * Spec §5 Retro inputs: the runs whose transcript artifacts the retro reads. The build run's id ends the branch the
 * code named (`agent/issue-<n>-<run id>`, implement and the queue); each review run's id is in the App's own review
 * claim comment (`<!-- factory:review -->`, the run link). Nothing else names a run: the PR body holds agent text.
 */
export function transcriptRuns(headRef: string, comments: readonly { author: string; body: string }[], botLogin: string): number[] {
  const build = /^agent\/issue-\d+-(\d+)$/.exec(headRef)?.[1];
  const reviews = comments
    .filter((c) => c.author === botLogin && c.body.startsWith(`${marker("review")}\n`))
    .flatMap((c) => {
      const id = /\/actions\/runs\/(\d+)/.exec(c.body)?.[1];
      return id === undefined ? [] : [Number(id)];
    });
  return [...new Set([...(build === undefined ? [] : [Number(build)]), ...reviews])];
}

/** A submitted review as the retro reads it; `association` is the API's `author_association`. */
export interface ReviewText {
  author: string;
  association: string;
  state: string;
  body: string;
}

/**
 * The `reviews.md` input file. Spec §6 item 3: trusted people's reviews without a factory marker (agentComments), and
 * the App's own verdicts, which open with `<!-- factory:review:verdict -->` (review.ts writes them, defused). Reviews
 * with no body (a bare approval) say nothing.
 */
export function reviewsFile(reviews: readonly ReviewText[], botLogin: string): string {
  const verdict = marker("review", "verdict");
  const trusted = new Set(agentComments(reviews));
  const kept = reviews.filter(
    (r) => r.body.trim() !== "" && (trusted.has(r) || (r.author === botLogin && r.body.startsWith(verdict))),
  );
  return kept.length === 0 ? "No reviews.\n" : kept.map((r) => `## Review by @${r.author} (${r.state})\n\n${r.body}\n`).join("\n");
}
