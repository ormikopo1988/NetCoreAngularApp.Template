// Thin GitHub client (REST, plus one GraphQL read for the edit history): reads what the decisions need and
// carries out their actions.
// No decisions here (they live in decisions.ts, behind tests); proved by the live tracer (#26, #28), review (#29) and
// implement (#30) runs; the sweep reads (#32) by its own runs.

import { createSign } from "node:crypto";
import { basename } from "node:path";
import type { Action, Comment, Edit, IssueSnapshot } from "./decisions.ts";
import type { PullRequestRequest } from "./implement.ts";
import type { ReviewRequest } from "./review.ts";
import type { WorkflowRun } from "./sweep.ts";

export interface GitHubClient {
  apiUrl: string;
  /** GITHUB_GRAPHQL_URL */
  graphqlUrl: string;
  /** `owner/name` */
  repo: string;
  /** An App installation token, or an App JWT for the /installation endpoint. */
  token: string;
}

export async function request(gh: GitHubClient, method: string, path: string, body?: unknown): Promise<Response> {
  const init: RequestInit = {
    method,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${gh.token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "factory-scripts",
    },
  };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  return fetch(`${gh.apiUrl}/repos/${gh.repo}${path}`, init);
}

export async function ensureOk(response: Response, what: string): Promise<Response> {
  if (!response.ok) {
    throw new Error(`${what}: HTTP ${response.status} ${await response.text()}`);
  }
  return response;
}

export async function getJson<T>(gh: GitHubClient, path: string, what: string): Promise<T> {
  const response = await ensureOk(await request(gh, "GET", path), what);
  return (await response.json()) as T;
}

/** Labels, every comment and the text's edit history of the issue, read now (the event payload is as of label time). */
export async function readIssue(gh: GitHubClient, issueNumber: number, triggerLabel: string): Promise<IssueSnapshot> {
  const issue = await getJson<{ labels: { name: string }[] }>(gh, `/issues/${issueNumber}`, `read issue #${issueNumber}`);
  const { labeledAt, labeledBy, edits } = await readTextHistory(gh, issueNumber, triggerLabel);
  return { labels: issue.labels.map((l) => l.name), comments: await readComments(gh, issueNumber), labeledAt, labeledBy, edits };
}

/** Comments from `page` on, 100 per page, one page after another until a short page. */
export async function readComments(gh: GitHubClient, issueNumber: number, page = 1): Promise<Comment[]> {
  const batch = await getJson<{ user: { login: string } | null; author_association: string; body: string | null }[]>(
    gh,
    `/issues/${issueNumber}/comments?per_page=100&page=${page}`,
    `read comments of #${issueNumber}`,
  );
  const comments = batch.map((c) => ({ author: c.user?.login ?? "", association: c.author_association, body: c.body ?? "" }));
  return batch.length < 100 ? comments : [...comments, ...(await readComments(gh, issueNumber, page + 1))];
}

interface Actor {
  databaseId?: number;
}

interface TextHistory {
  userContentEdits: { totalCount: number; nodes: { editedAt: string; editor: Actor | null }[] };
  timelineItems: {
    totalCount: number;
    nodes: (
      | { __typename: "LabeledEvent"; createdAt: string; label: { name: string }; actor: Actor | null }
      | { __typename: "RenamedTitleEvent"; createdAt: string; actor: Actor | null }
    )[];
  };
}

/** The same fields on an issue and on a pull request (the review task's trigger sits on a PR). */
const TEXT_HISTORY_FIELDS = `
        userContentEdits(first: 100) {
          totalCount
          nodes { editedAt editor { ... on User { databaseId } ... on Bot { databaseId } } }
        }
        timelineItems(last: 100, itemTypes: [LABELED_EVENT, RENAMED_TITLE_EVENT]) {
          totalCount
          nodes {
            __typename
            ... on LabeledEvent { createdAt label { name } actor { ... on User { databaseId } ... on Bot { databaseId } } }
            ... on RenamedTitleEvent { createdAt actor { ... on User { databaseId } ... on Bot { databaseId } } }
          }
        }`;

const TEXT_HISTORY_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    issueOrPullRequest(number: $number) {
      ... on Issue {${TEXT_HISTORY_FIELDS}
      }
      ... on PullRequest {${TEXT_HISTORY_FIELDS}
      }
    }
  }
}`;

/**
 * Spec §6 item 4: when the trigger label was last applied to the issue or PR (and by whom), and who changed the body
 * (userContentEdits) or the title (renamed events), and when. Only GraphQL names the editors. More than 100 body
 * edits fails the read rather than judge on part of the history. `complete` is false when there are more than 100
 * label and rename events: the last 100 hold every one after a recent trigger label, but not older renames.
 * On a pull request GitHub's totalCount ignores itemTypes and counts every timeline item (seen 2026-12-08, PR #81:
 * 3 items, 0 label or rename events), so `complete` is only meaningful for issues; specFile reads it only there.
 */
export async function readTextHistory(
  gh: GitHubClient,
  issueNumber: number,
  triggerLabel: string,
): Promise<Pick<IssueSnapshot, "labeledAt" | "edits"> & { labeledBy: number | null; complete: boolean }> {
  const [owner, name] = gh.repo.split("/");
  const response = await ensureOk(
    await fetch(gh.graphqlUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${gh.token}`, "Content-Type": "application/json", "User-Agent": "factory-scripts" },
      body: JSON.stringify({ query: TEXT_HISTORY_QUERY, variables: { owner, name, number: issueNumber } }),
    }),
    `read the edit history of #${issueNumber}`,
  );
  const result = (await response.json()) as {
    data?: { repository: { issueOrPullRequest: TextHistory } };
    errors?: { message: string }[];
  };
  if (result.data === undefined || result.errors !== undefined) {
    throw new Error(`read the edit history of #${issueNumber}: ${JSON.stringify(result.errors ?? result)}`);
  }
  const { userContentEdits, timelineItems } = result.data.repository.issueOrPullRequest;
  if (userContentEdits.totalCount > userContentEdits.nodes.length) {
    throw new Error(`#${issueNumber} has ${userContentEdits.totalCount} body edits; the guard reads 100 at most`);
  }
  const editorId = (actor: Actor | null): number | null => actor?.databaseId ?? null;
  const edits: Edit[] = [
    ...userContentEdits.nodes.map((e) => ({ editorId: editorId(e.editor), at: e.editedAt })),
    ...timelineItems.nodes.flatMap((item) =>
      item.__typename === "RenamedTitleEvent" ? [{ editorId: editorId(item.actor), at: item.createdAt }] : [],
    ),
  ];
  const latest = timelineItems.nodes
    .flatMap((item) => (item.__typename === "LabeledEvent" && item.label.name === triggerLabel ? [item] : []))
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .at(-1);
  return {
    labeledAt: latest?.createdAt,
    labeledBy: latest === undefined ? null : editorId(latest.actor),
    edits,
    complete: timelineItems.totalCount <= timelineItems.nodes.length,
  };
}

/** Carries out the actions one after another, in order; stops at the first failure. */
export async function applyActions(gh: GitHubClient, issueNumber: number, actions: Action[]): Promise<void> {
  await actions.reduce<Promise<void>>(
    (previous, action) => previous.then(() => applyAction(gh, issueNumber, action)),
    Promise.resolve(),
  );
}

async function applyAction(gh: GitHubClient, issueNumber: number, action: Action): Promise<void> {
  switch (action.kind) {
    case "addLabel":
      await ensureOk(
        await request(gh, "POST", `/issues/${issueNumber}/labels`, { labels: [action.label] }),
        `add ${action.label}`,
      );
      break;
    case "removeLabel": {
      const response = await request(gh, "DELETE", `/issues/${issueNumber}/labels/${encodeURIComponent(action.label)}`);
      // 404: the label was not on the issue, which is the state we wanted.
      if (response.status !== 404) {
        await ensureOk(response, `remove ${action.label}`);
      }
      break;
    }
    case "comment":
      await ensureOk(await request(gh, "POST", `/issues/${issueNumber}/comments`, { body: action.body }), "post comment");
      break;
    case "closeAsDuplicate":
      await ensureOk(
        await request(gh, "PATCH", `/issues/${issueNumber}`, {
          state: "closed",
          state_reason: "duplicate",
          duplicate_issue_id: action.duplicateIssueId,
        }),
        `close #${issueNumber} as a duplicate`,
      );
      break;
  }
  console.log(`done: ${action.kind} ${"label" in action ? action.label : ""}`.trimEnd());
}

/** A 9-minute App JWT (RS256), as GitHub's App authentication requires; backdated 60 s for clock drift. */
export function appJwt(appId: string, privateKeyPem: string): string {
  const now = Math.floor(Date.now() / 1000);
  const encode = (part: object): string => Buffer.from(JSON.stringify(part)).toString("base64url");
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iat: now - 60, exp: now + 540, iss: appId })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(privateKeyPem.replaceAll(String.raw`\n`, "\n"), "base64url");
  return `${unsigned}.${signature}`;
}

/** The permissions the App's installation on this repository holds (GET /repos/{repo}/installation, App JWT). */
export async function readInstallationPermissions(gh: GitHubClient): Promise<Record<string, string>> {
  const installation = await getJson<{ permissions: Record<string, string> }>(gh, "/installation", "read the App installation");
  return installation.permissions;
}

export interface IssueText {
  /** The issue's id (not its number): what closing another issue as its duplicate names. */
  id: number;
  authorId: number;
  open: boolean;
  labels: string[];
  title: string;
  body: string;
  /** True when the number names a pull request (the issues API serves both). */
  isPullRequest: boolean;
}

/** Title, body and author of an issue, read now: the text an agent run is given (spec §6 item 3). */
export async function readIssueText(gh: GitHubClient, issueNumber: number): Promise<IssueText> {
  return issueText(await getJson<IssueJson>(gh, `/issues/${issueNumber}`, `read issue #${issueNumber}`));
}

/** readIssueText, or undefined when there is no such issue (404, or 410: deleted or transferred). */
export async function findIssueText(gh: GitHubClient, issueNumber: number): Promise<IssueText | undefined> {
  const response = await request(gh, "GET", `/issues/${issueNumber}`);
  if (response.status === 404 || response.status === 410) {
    return undefined;
  }
  return issueText((await (await ensureOk(response, `read issue #${issueNumber}`)).json()) as IssueJson);
}

interface IssueJson {
  id: number;
  user: { id: number };
  state: string;
  title: string;
  body: string | null;
  labels: { name: string }[];
  pull_request?: unknown;
}

function issueText(issue: IssueJson): IssueText {
  return {
    id: issue.id,
    authorId: issue.user.id,
    open: issue.state === "open",
    labels: issue.labels.map((l) => l.name),
    title: issue.title,
    body: issue.body ?? "",
    isPullRequest: issue.pull_request !== undefined,
  };
}

export interface PullRequest {
  body: string;
  draft: boolean;
  /** GraphQL node id, for the ready-for-review mutation. */
  nodeId: string;
  headRef: string;
  headRepo: string;
  baseRef: string;
}

/** The pull request as it is now (spec §6 item 7: branch and base come from the API, not from agent files). */
export async function readPullRequest(gh: GitHubClient, number: number): Promise<PullRequest> {
  const pr = await getJson<{
    body: string | null;
    draft: boolean;
    node_id: string;
    head: { ref: string; repo: { full_name: string } | null };
    base: { ref: string };
  }>(gh, `/pulls/${number}`, `read PR #${number}`);
  return {
    body: pr.body ?? "",
    draft: pr.draft,
    nodeId: pr.node_id,
    headRef: pr.head.ref,
    headRepo: pr.head.repo?.full_name ?? "",
    baseRef: pr.base.ref,
  };
}

/** POST a review; the request's `event` is typed COMMENT only (review.ts planReview). */
export async function postReview(gh: GitHubClient, number: number, review: ReviewRequest): Promise<Response> {
  return request(gh, "POST", `/pulls/${number}/reviews`, review);
}

/** Draft to ready: REST has no endpoint for it, so the GraphQL mutation. */
export async function markReadyForReview(gh: GitHubClient, nodeId: string): Promise<void> {
  const response = await ensureOk(
    await fetch(gh.graphqlUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${gh.token}`, "Content-Type": "application/json", "User-Agent": "factory-scripts" },
      body: JSON.stringify({
        query: "mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { isDraft } } }",
        variables: { id: nodeId },
      }),
    }),
    "mark the PR ready for review",
  );
  const result = (await response.json()) as { errors?: { message: string }[] };
  if (result.errors !== undefined) {
    throw new Error(`mark the PR ready for review: ${JSON.stringify(result.errors)}`);
  }
}

/** Opens the pull request (draft, typed in implement.ts) and returns its number. */
export async function createPullRequest(gh: GitHubClient, pr: PullRequestRequest): Promise<number> {
  const response = await ensureOk(await request(gh, "POST", "/pulls", pr), `open a PR from ${pr.head}`);
  return ((await response.json()) as { number: number }).number;
}

/** Numbers of the open issues and PRs carrying `label` (the issues API serves both), every page. */
export async function listLabelled(gh: GitHubClient, label: string, page = 1): Promise<number[]> {
  const batch = await getJson<{ number: number }[]>(
    gh,
    `/issues?labels=${encodeURIComponent(label)}&state=open&per_page=100&page=${page}`,
    `list issues labelled ${label}`,
  );
  const numbers = batch.map((issue) => issue.number);
  return batch.length < 100 ? numbers : [...numbers, ...(await listLabelled(gh, label, page + 1))];
}

/**
 * Issues (not PRs) labelled `label` with author and body: the open ones (`state: "open"`), or all updated since an
 * ISO 8601 time. One page of 100: alarm issues are few.
 */
export async function listIssues(
  gh: GitHubClient,
  label: string,
  filter: { state: "open" } | { state: "all"; since: string },
): Promise<{ number: number; author: string; open: boolean; body: string }[]> {
  const since = filter.state === "all" ? `&since=${encodeURIComponent(filter.since)}` : "";
  const issues = await getJson<
    { number: number; user: { login: string } | null; state: string; body: string | null; pull_request?: unknown }[]
  >(gh, `/issues?labels=${encodeURIComponent(label)}&state=${filter.state}${since}&per_page=100`, `list ${label} issues`);
  return issues
    .filter((issue) => issue.pull_request === undefined)
    .map((issue) => ({ number: issue.number, author: issue.user?.login ?? "", open: issue.state === "open", body: issue.body ?? "" }));
}

/** A workflow run's `status`, or undefined when there is no such run (deleted, or never existed). */
export async function readRunStatus(gh: GitHubClient, runId: number): Promise<string | undefined> {
  const response = await request(gh, "GET", `/actions/runs/${runId}`);
  if (response.status === 404) {
    return undefined;
  }
  return ((await (await ensureOk(response, `read run ${runId}`)).json()) as { status: string | null }).status ?? "unknown";
}

export interface Workflow {
  name: string;
  path: string;
  state: string;
}

/** The repository's workflows (one page of 100: this repository has a dozen). */
export async function listWorkflows(gh: GitHubClient): Promise<Workflow[]> {
  const result = await getJson<{ workflows: Workflow[] }>(gh, "/actions/workflows?per_page=100", "list workflows");
  return result.workflows.map(({ name, path, state }) => ({ name, path, state }));
}

interface RunJson {
  id: number;
  name: string | null;
  path: string;
  conclusion: string | null;
  html_url: string;
  created_at: string;
}

/** Runs of one workflow (by file name) matching `query` (the API's filters), every page. */
async function listRuns(gh: GitHubClient, file: string, query: string, page = 1): Promise<RunJson[]> {
  const result = await getJson<{ workflow_runs: RunJson[] }>(
    gh,
    `/actions/workflows/${encodeURIComponent(file)}/runs?${query}&per_page=100&page=${page}`,
    `list runs of ${file}`,
  );
  const runs = result.workflow_runs;
  return runs.length < 100 ? runs : [...runs, ...(await listRuns(gh, file, query, page + 1))];
}

/** Runs of the workflow at `path` created since `since` (ISO 8601). */
export async function listRunsSince(gh: GitHubClient, path: string, since: string): Promise<WorkflowRun[]> {
  const runs = await listRuns(gh, basename(path), `created=${encodeURIComponent(`>=${since}`)}`);
  return runs.map((run) => ({ id: run.id, workflow: run.name ?? path, path: run.path, conclusion: run.conclusion, htmlUrl: run.html_url }));
}

/** created_at of the latest schedule-event run of the workflow at `path`; undefined when it never ran on schedule. */
export async function lastScheduledRunAt(gh: GitHubClient, path: string): Promise<string | undefined> {
  const result = await getJson<{ workflow_runs: RunJson[] }>(
    gh,
    `/actions/workflows/${encodeURIComponent(basename(path))}/runs?event=schedule&per_page=1`,
    `list scheduled runs of ${path}`,
  );
  return result.workflow_runs[0]?.created_at;
}

/** Opens an issue with its labels (GitHub creates a label that does not exist yet) and returns its number. */
export async function createIssue(gh: GitHubClient, title: string, body: string, labels: readonly string[]): Promise<number> {
  const response = await ensureOk(await request(gh, "POST", "/issues", { title, body, labels }), `open issue ${title}`);
  return ((await response.json()) as { number: number }).number;
}

/** An open issue as the explore task lists it. */
export interface OpenIssue {
  number: number;
  title: string;
  body: string;
  authorId: number;
  labels: string[];
}

/** Every open issue (not PRs), oldest first, every page. */
export async function listOpenIssues(gh: GitHubClient, page = 1): Promise<OpenIssue[]> {
  const batch = await getJson<
    { number: number; title: string; body: string | null; user: { id: number } | null; labels: { name: string }[]; pull_request?: unknown }[]
  >(gh, `/issues?state=open&sort=created&direction=asc&per_page=100&page=${page}`, "list open issues");
  const issues = batch
    .filter((issue) => issue.pull_request === undefined)
    .map((issue) => ({
      number: issue.number,
      title: issue.title,
      body: issue.body ?? "",
      authorId: issue.user?.id ?? 0,
      labels: issue.labels.map((l) => l.name),
    }));
  return batch.length < 100 ? issues : [...issues, ...(await listOpenIssues(gh, page + 1))];
}
