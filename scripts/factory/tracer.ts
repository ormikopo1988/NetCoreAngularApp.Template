// Entry point of .github/workflows/factory-tracer.yml (spec §7 step 12): one sub-command per workflow step.
//
//   node scripts/factory/tracer.ts gate      sender check; output go=true|false. Needs FACTORY_TRUSTED_IDS
//   node scripts/factory/tracer.ts probe     App permissions equal setup.md §1, else fail. Needs FACTORY_APP_ID, FACTORY_APP_PRIVATE_KEY
//   node scripts/factory/tracer.ts claim     claim, skip or loop cap; output claimed=true|false. Needs GH_TOKEN, BOT_LOGIN
//   node scripts/factory/tracer.ts release   release the claim. Needs GH_TOKEN, BOT_LOGIN, JOB_STATUS
//
// Reads the event from GITHUB_EVENT_PATH; ids come from the event, never from issue text (spec §6 item 7).
// Scaffolding: removed with the workflow when the review task lands; decisions.ts and github.ts stay.

import { appendFileSync, readFileSync } from "node:fs";
import {
  appPermissionProblems,
  gate,
  JOB_STATUSES,
  planClaim,
  planRelease,
  type JobStatus,
  type Run,
} from "./decisions.ts";
import { appJwt, applyActions, readInstallationPermissions, readIssue, type GitHubClient } from "./github.ts";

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

function jobStatus(): JobStatus {
  const value = env("JOB_STATUS");
  const status = JOB_STATUSES.find((s) => s === value);
  if (status === undefined) {
    throw new Error(`JOB_STATUS '${value}' is not one of ${JOB_STATUSES.join(", ")}`);
  }
  return status;
}

const event = JSON.parse(readFileSync(env("GITHUB_EVENT_PATH"), "utf8")) as {
  sender: { id: number };
  issue: { number: number };
};
const issueNumber = event.issue.number;

function client(token = env("GH_TOKEN")): GitHubClient {
  return { apiUrl: env("GITHUB_API_URL"), repo: env("GITHUB_REPOSITORY"), token };
}

function currentRun(): Run {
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
  case "probe": {
    const jwt = appJwt(env("FACTORY_APP_ID"), env("FACTORY_APP_PRIVATE_KEY"));
    const installed = await readInstallationPermissions(client(jwt));
    const problems = appPermissionProblems(installed);
    summary(`probe: installation permissions ${JSON.stringify(installed)}`);
    if (problems.length > 0) {
      summary(`probe: differs from docs/factory/setup.md §1: ${problems.join("; ")}`);
      process.exit(1);
    }
    summary("probe: matches docs/factory/setup.md §1");
    break;
  }
  case "claim": {
    const decision = planClaim(await readIssue(client(), issueNumber), currentRun());
    // Set before acting: if an action fails half-way, the release step still takes agent:in-progress off.
    output("claimed", String(decision.outcome === "claim"));
    summary(`claim: ${decision.outcome}, ${decision.reason}`);
    await applyActions(client(), issueNumber, decision.actions);
    break;
  }
  case "release": {
    const status = jobStatus();
    summary(`release: job ${status}`);
    await applyActions(client(), issueNumber, planRelease(status, currentRun()));
    break;
  }
  default:
    console.error(`usage: node scripts/factory/tracer.ts gate|probe|claim|release (got '${command ?? ""}')`);
    process.exit(2);
}
