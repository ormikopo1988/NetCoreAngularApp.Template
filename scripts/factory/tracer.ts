// Entry point of .github/workflows/factory-tracer.yml (spec §7 step 12): one sub-command per workflow step.
//
//   node scripts/factory/tracer.ts gate      sender check; output go=true|false. Needs FACTORY_TRUSTED_IDS
//   node scripts/factory/tracer.ts claim     claim, skip or loop cap; output claimed=true|false. Needs GH_TOKEN, BOT_LOGIN
//   node scripts/factory/tracer.ts release   release the claim. Needs GH_TOKEN, JOB_STATUS
//
// Reads the event from GITHUB_EVENT_PATH; ids come from the event, never from issue text (spec §6 item 7).
// Scaffolding: removed with the workflow when the review task lands; decisions.ts and github.ts stay.

import { appendFileSync, readFileSync } from "node:fs";
import { gate, planClaim, planRelease, type JobStatus, type Run } from "./decisions.ts";
import { applyActions, readIssue, type GitHubClient } from "./github.ts";

function env(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") {
    throw new Error(`${name} is not set`);
  }
  return value;
}

function output(name: string, value: string): void {
  appendFileSync(env("GITHUB_OUTPUT"), `${name}=${value}\n`);
}

function summary(line: string): void {
  console.log(line);
  appendFileSync(env("GITHUB_STEP_SUMMARY"), `${line}\n`);
}

const event = JSON.parse(readFileSync(env("GITHUB_EVENT_PATH"), "utf8")) as {
  sender: { id: number };
  issue: { number: number };
};
const issue = event.issue.number;

function client(): GitHubClient {
  return { apiUrl: env("GITHUB_API_URL"), repo: env("GITHUB_REPOSITORY"), token: env("GH_TOKEN") };
}

function run(): Run {
  return {
    task: "tracer",
    botLogin: env("BOT_LOGIN"),
    runUrl: `${env("GITHUB_SERVER_URL")}/${env("GITHUB_REPOSITORY")}/actions/runs/${env("GITHUB_RUN_ID")}`,
  };
}

const command = process.argv[2];
switch (command) {
  case "gate": {
    // An unset variable reads as empty, which gate() refuses.
    const decision = gate(event.sender.id, process.env["FACTORY_TRUSTED_IDS"] ?? "");
    output("go", String(decision.go));
    summary(decision.go ? `gate: sender ${event.sender.id} trusted` : `gate: refused, ${decision.reason}; nothing written`);
    break;
  }
  case "claim": {
    const decision = planClaim(await readIssue(client(), issue), run());
    // Set before acting: if an action fails half-way, the release step still takes agent:in-progress off.
    output("claimed", String(decision.outcome === "claim"));
    summary(`claim: ${decision.outcome}, ${decision.reason}`);
    await applyActions(client(), issue, decision.actions);
    break;
  }
  case "release": {
    const status = env("JOB_STATUS") as JobStatus;
    summary(`release: job ${status}`);
    await applyActions(client(), issue, planRelease(status, run()));
    break;
  }
  default:
    console.error(`usage: node scripts/factory/tracer.ts gate|claim|release (got '${command ?? ""}')`);
    process.exit(2);
}
