// The decompose and queue tasks' GitHub reads and writes (spec §5 "Decompose and queue", #39): a spec's children by
// label. The labels those runs create: github-labels.ts. No decisions here (decompose.ts, queue.ts).

import { getJson, type GitHubClient } from "./github.ts";

/** An issue as the queue lists a spec's children. */
export interface LabelledIssue {
  number: number;
  author: string;
  open: boolean;
  labels: string[];
  body: string;
}

/** Issues (not PRs) carrying `label`, open and closed, every page. */
export async function listIssuesWithLabel(gh: GitHubClient, label: string, page = 1): Promise<LabelledIssue[]> {
  const batch = await getJson<
    { number: number; user: { login: string } | null; state: string; labels: { name: string }[]; body: string | null; pull_request?: unknown }[]
  >(gh, `/issues?labels=${encodeURIComponent(label)}&state=all&per_page=100&page=${page}`, `list issues labelled ${label}`);
  const issues = batch
    .filter((issue) => issue.pull_request === undefined)
    .map((issue) => ({
      number: issue.number,
      author: issue.user?.login ?? "",
      open: issue.state === "open",
      labels: issue.labels.map((l) => l.name),
      body: issue.body ?? "",
    }));
  return batch.length < 100 ? issues : [...issues, ...(await listIssuesWithLabel(gh, label, page + 1))];
}
