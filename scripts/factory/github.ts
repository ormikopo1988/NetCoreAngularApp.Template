// Thin GitHub REST client: reads what the decisions need and carries out their actions.
// No decisions here (they live in decisions.ts, behind tests); proved by the live tracer run.

import { createSign } from "node:crypto";
import type { Action, IssueSnapshot } from "./decisions.ts";

export interface GitHubClient {
  apiUrl: string;
  /** `owner/name` */
  repo: string;
  /** An App installation token, or an App JWT for the /installation endpoint. */
  token: string;
}

async function request(gh: GitHubClient, method: string, path: string, body?: unknown): Promise<Response> {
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

async function ensureOk(response: Response, what: string): Promise<Response> {
  if (!response.ok) {
    throw new Error(`${what}: HTTP ${response.status} ${await response.text()}`);
  }
  return response;
}

async function getJson<T>(gh: GitHubClient, path: string, what: string): Promise<T> {
  const response = await ensureOk(await request(gh, "GET", path), what);
  return (await response.json()) as T;
}

/** Labels and every comment of the issue, read now (the event payload is as of label time). */
export async function readIssue(gh: GitHubClient, issueNumber: number): Promise<IssueSnapshot> {
  const issue = await getJson<{ labels: { name: string }[] }>(gh, `/issues/${issueNumber}`, `read issue #${issueNumber}`);
  return { labels: issue.labels.map((l) => l.name), comments: await readComments(gh, issueNumber, 1) };
}

/** Comments from `page` on, 100 per page, one page after another until a short page. */
async function readComments(gh: GitHubClient, issueNumber: number, page: number): Promise<IssueSnapshot["comments"]> {
  const batch = await getJson<{ user: { login: string } | null; body: string | null }[]>(
    gh,
    `/issues/${issueNumber}/comments?per_page=100&page=${page}`,
    `read comments of #${issueNumber}`,
  );
  const comments = batch.map((c) => ({ author: c.user?.login ?? "", body: c.body ?? "" }));
  return batch.length < 100 ? comments : [...comments, ...(await readComments(gh, issueNumber, page + 1))];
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
  }
  console.log(`done: ${action.kind} ${action.kind === "comment" ? "" : action.label}`.trimEnd());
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
  authorId: number;
  title: string;
  body: string;
  /** True when the number names a pull request (the issues API serves both). */
  isPullRequest: boolean;
}

/** Title, body and author of an issue, read now: the text an agent run is given (spec §6 item 3). */
export async function readIssueText(gh: GitHubClient, issueNumber: number): Promise<IssueText> {
  const issue = await getJson<{ user: { id: number }; title: string; body: string | null; pull_request?: unknown }>(
    gh,
    `/issues/${issueNumber}`,
    `read issue #${issueNumber}`,
  );
  return {
    authorId: issue.user.id,
    title: issue.title,
    body: issue.body ?? "",
    isPullRequest: issue.pull_request !== undefined,
  };
}
