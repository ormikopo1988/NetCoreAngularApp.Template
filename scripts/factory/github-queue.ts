// The decompose and queue tasks' GitHub reads and writes (spec §5 "Decompose and queue", #39): a spec's children by
// label, and the labels those runs create. No decisions here (decompose.ts, queue.ts).

import { ensureOk, getJson, request, type GitHubClient } from "./github.ts";

/**
 * Creates the label when the repository has none by that name (HTTP 422: it exists already). The queue's labels
 * (`spec:<n>`, `chain:<n>`, `agent:queued`) are made by the run that first applies them.
 */
export async function ensureLabel(gh: GitHubClient, name: string, description: string): Promise<void> {
  const response = await request(gh, "POST", "/labels", { name, color: "C5DEF5", description });
  if (response.status !== 422) {
    await ensureOk(response, `create label ${name}`);
  }
}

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
