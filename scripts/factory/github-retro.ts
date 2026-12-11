// The retro task's GitHub reads (spec §5 "Retro", #40): the merged PR, its reviews and its commits. No decisions
// here (retro.ts).

import { getJson, type GitHubClient } from "./github.ts";
import type { MergedPullRequest } from "./retro.ts";

/** The merged PR as read now, with what the inputs step needs besides the claim's facts. */
export interface MergedPullRequestText extends MergedPullRequest {
  title: string;
  body: string;
  /** The merge (or squash) commit on the base branch; null when not merged. */
  mergeCommitSha: string | null;
}

export async function readMergedPullRequest(gh: GitHubClient, number: number): Promise<MergedPullRequestText> {
  const pr = await getJson<{
    number: number;
    title: string;
    body: string | null;
    merged: boolean;
    merged_at: string | null;
    merged_by: { id: number } | null;
    merge_commit_sha: string | null;
    user: { id: number };
    labels: { name: string }[];
    head: { ref: string; repo: { full_name: string } | null };
  }>(gh, `/pulls/${number}`, `read PR #${number}`);
  return {
    number: pr.number,
    title: pr.title,
    body: pr.body ?? "",
    merged: pr.merged,
    mergedAt: pr.merged_at ?? undefined,
    mergedById: pr.merged_by?.id ?? null,
    mergeCommitSha: pr.merged ? pr.merge_commit_sha : null,
    authorId: pr.user.id,
    labels: pr.labels.map((l) => l.name),
    headRef: pr.head.ref,
    headInRepo: pr.head.repo?.full_name === gh.repo,
  };
}

/** A submitted review; `association` is the API's `author_association`. */
export interface Review {
  author: string;
  association: string;
  state: string;
  body: string;
}

/** The PR's reviews, 100 per page, every page. */
export async function readReviews(gh: GitHubClient, number: number, page = 1): Promise<Review[]> {
  const batch = await getJson<{ user: { login: string } | null; author_association: string; state: string; body: string | null }[]>(
    gh,
    `/pulls/${number}/reviews?per_page=100&page=${page}`,
    `read reviews of #${number}`,
  );
  const reviews = batch.map((r) => ({ author: r.user?.login ?? "", association: r.author_association, state: r.state, body: r.body ?? "" }));
  return batch.length < 100 ? reviews : [...reviews, ...(await readReviews(gh, number, page + 1))];
}

/** The PR's commits (GitHub lists 250 at most), 100 per page, every page: who made each, and its first line. */
export async function readPullCommits(gh: GitHubClient, number: number, page = 1): Promise<{ sha: string; author: string; subject: string }[]> {
  const batch = await getJson<{ sha: string; author: { login: string } | null; commit: { message: string; author: { name: string } | null } }[]>(
    gh,
    `/pulls/${number}/commits?per_page=100&page=${page}`,
    `read commits of #${number}`,
  );
  const commits = batch.map((c) => ({
    sha: c.sha.slice(0, 7),
    author: c.author?.login ?? c.commit.author?.name ?? "unknown",
    subject: c.commit.message.split("\n")[0] ?? "",
  }));
  return batch.length < 100 ? commits : [...commits, ...(await readPullCommits(gh, number, page + 1))];
}
