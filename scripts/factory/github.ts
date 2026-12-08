// Thin GitHub REST client: reads the issue snapshot the decisions need and carries out their actions.
// No decisions here (they live in decisions.ts, behind tests); proved by the live tracer run.

import type { Action, IssueSnapshot } from "./decisions.ts";

export interface GitHubClient {
  apiUrl: string;
  /** `owner/name` */
  repo: string;
  token: string;
}

async function call(gh: GitHubClient, method: string, path: string, body?: unknown): Promise<Response> {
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

async function ok(response: Response, what: string): Promise<Response> {
  if (!response.ok) {
    throw new Error(`${what}: HTTP ${response.status} ${await response.text()}`);
  }
  return response;
}

/** Labels and every comment of the issue, read now (the event payload is as of label time). */
export async function readIssue(gh: GitHubClient, issue: number): Promise<IssueSnapshot> {
  const data = (await (await ok(await call(gh, "GET", `/issues/${issue}`), `read issue #${issue}`)).json()) as {
    labels: { name: string }[];
  };
  const comments: IssueSnapshot["comments"] = [];
  for (let page = 1; ; page++) {
    const batch = (await (
      await ok(await call(gh, "GET", `/issues/${issue}/comments?per_page=100&page=${page}`), `read comments of #${issue}`)
    ).json()) as { user: { login: string } | null; body: string | null }[];
    comments.push(...batch.map((c) => ({ author: c.user?.login ?? "", body: c.body ?? "" })));
    if (batch.length < 100) {
      break;
    }
  }
  return { labels: data.labels.map((l) => l.name), comments };
}

/** Carries out the actions in order; stops at the first failure. */
export async function applyActions(gh: GitHubClient, issue: number, actions: Action[]): Promise<void> {
  for (const action of actions) {
    switch (action.kind) {
      case "addLabel":
        await ok(await call(gh, "POST", `/issues/${issue}/labels`, { labels: [action.label] }), `add ${action.label}`);
        break;
      case "removeLabel": {
        const response = await call(gh, "DELETE", `/issues/${issue}/labels/${encodeURIComponent(action.label)}`);
        // 404: the label was not on the issue, which is the state we wanted.
        if (response.status !== 404) {
          await ok(response, `remove ${action.label}`);
        }
        break;
      }
      case "comment":
        await ok(await call(gh, "POST", `/issues/${issue}/comments`, { body: action.body }), "post comment");
        break;
    }
    console.log(`done: ${action.kind} ${action.kind === "comment" ? "" : action.label}`.trimEnd());
  }
}
