// What every factory step CLI (agent-step.ts, review-step.ts, implement-step.ts) reads from and writes to the
// Actions runner: environment, step outputs and summary, git, the GitHub client. No decisions here.

import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { runStatus, type Comment, type JobStatus } from "./decisions.ts";
import type { GitHubClient } from "./github.ts";

export function env(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") {
    throw new Error(`${name} is not set`);
  }
  return value;
}

export function output(name: string, value: string): void {
  appendFileSync(env("GITHUB_OUTPUT"), `${name}=${value}\n`);
}

export function summary(line: string): void {
  console.log(line);
  appendFileSync(env("GITHUB_STEP_SUMMARY"), `${line}\n`);
}

export function fail(line: string): never {
  summary(line);
  console.log(`::error::${line}`);
  process.exit(1);
}

export function git(...args: string[]): string {
  // Absolute path (GIT_BIN): no lookup through PATH, which the agent shares.
  const result = spawnSync(env("GIT_BIN"), args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  }
  return result.stdout;
}

/** The run's status for the release: AGENT_RESULT (`needs.agent.result`) and JOB_STATUS (`job.status`), parsed at the edge. */
export function releaseStatus(): JobStatus {
  return runStatus(process.env["AGENT_RESULT"] ?? "", process.env["JOB_STATUS"] ?? "");
}

/** The client for GH_TOKEN on this repository. */
export function client(): GitHubClient {
  return {
    apiUrl: env("GITHUB_API_URL"),
    graphqlUrl: env("GITHUB_GRAPHQL_URL"),
    repo: env("GITHUB_REPOSITORY"),
    token: env("GH_TOKEN"),
  };
}

export function runUrl(): string {
  return `${env("GITHUB_SERVER_URL")}/${env("GITHUB_REPOSITORY")}/actions/runs/${env("GITHUB_RUN_ID")}`;
}

/** Runs `step` on each item, one after another, in order (GitHub writes on several issues; stops at the first failure). */
export async function inOrder<T>(items: readonly T[], step: (item: T) => Promise<void>): Promise<void> {
  await items.reduce<Promise<void>>((previous, item) => previous.then(() => step(item)), Promise.resolve());
}

/** The `comments.md` input file: the comments agentComments() kept, or "No comments." */
export function commentsFile(comments: readonly Comment[]): string {
  return comments.length === 0 ? "No comments.\n" : comments.map((c) => `## Comment by @${c.author}\n\n${c.body}\n`).join("\n");
}
