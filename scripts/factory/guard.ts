// Trust guards run as plain workflow steps (spec §6, §7 step 14); the decisions live in decisions.ts.
//
//   node scripts/factory/guard.ts sender        sender of the event in FACTORY_TRUSTED_IDS, or the App's bot
//                                               (FACTORY_APP_BOT_ID) handing its own PR to review, or a schedule
//                                               event (no sender: runs as the repository, spec §6 item 10); output
//                                               go=true|false. Runs before any token exists, so a refused run writes nothing.
//   node scripts/factory/guard.ts bundle <file> <base>
//                                               the agent job's bundle (#88): git accepts it, it has one head, and
//                                               that head descends from <base>; fetches it to refs/factory/agent (the
//                                               work tree stays at <base>); output head=<sha>. Needs GIT_BIN
//   node scripts/factory/guard.ts paths <base> [<head>]
//                                               commits <base>..<head> (default HEAD) change no protected path, else
//                                               fail. Run right before every push (spec §6 item 8). Needs GIT_BIN, an
//                                               absolute path (no lookup through PATH).
//
// Reads the event from GITHUB_EVENT_PATH and its name from GITHUB_EVENT_NAME; every event but schedule carries `sender`.

import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { bundleHead, eventGate, protectedPaths } from "./decisions.ts";

function env(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") {
    throw new Error(`${name} is not set`);
  }
  return value;
}

function summary(line: string): void {
  console.log(line);
  appendFileSync(env("GITHUB_STEP_SUMMARY"), `${line}\n`);
}

function git(...args: string[]): { status: number | null; stdout: string; stderr: string } {
  return spawnSync(env("GIT_BIN"), args, { encoding: "utf8" });
}

function refuse(command: string, line: string): never {
  summary(`guard ${command}: push refused, ${line}`);
  console.log(`::error::push refused: ${line}`);
  process.exit(1);
}

const command = process.argv[2];
switch (command) {
  case "sender": {
    const event = JSON.parse(readFileSync(env("GITHUB_EVENT_PATH"), "utf8")) as {
      sender?: { id: number };
      label?: { name: string };
      pull_request?: { user: { id: number } };
    };
    const eventName = env("GITHUB_EVENT_NAME");
    const facts =
      event.sender === undefined
        ? undefined
        : { senderId: event.sender.id, label: event.label?.name, pullRequestAuthorId: event.pull_request?.user.id };
    // Unset variables read as empty: nobody trusted, and no hand-off from the App's bot.
    const decision = eventGate(eventName, facts, process.env["FACTORY_TRUSTED_IDS"] ?? "", process.env["FACTORY_APP_BOT_ID"] ?? "");
    appendFileSync(env("GITHUB_OUTPUT"), `go=${String(decision.go)}\n`);
    const who = facts === undefined ? `the ${eventName} event` : `sender ${facts.senderId}`;
    summary(decision.go ? `gate: ${who} goes` : `gate: refused, ${decision.reason}; nothing written`);
    break;
  }
  case "bundle": {
    const file = process.argv[3] ?? "";
    const base = process.argv[4] ?? "";
    if (file === "" || base === "") {
      console.error("usage: node scripts/factory/guard.ts bundle <file> <base>");
      process.exit(2);
    }
    // The bundle's format, and its prerequisites (the start commit) are in this checkout.
    const verify = git("bundle", "verify", "--quiet", file);
    if (verify.status !== 0) {
      refuse(command, `git refuses the bundle: ${verify.stderr.trim()}`);
    }
    const head = bundleHead(git("bundle", "list-heads", file).stdout);
    if (!head.ok) {
      refuse(command, head.reason);
    }
    // Into a ref of its own, never the work tree: the scripts that run next are this checkout's.
    const fetch = git("fetch", "--no-tags", "--no-write-fetch-head", file, "HEAD:refs/factory/agent");
    if (fetch.status !== 0) {
      refuse(command, `cannot fetch the bundle: ${fetch.stderr.trim()}`);
    }
    // On top of the commit the agent started from, so <base>..<head> is all of its work and nothing else.
    if (head.sha === base || git("merge-base", "--is-ancestor", base, head.sha).status !== 0) {
      refuse(command, `the bundle head ${head.sha} does not descend from ${base}`);
    }
    appendFileSync(env("GITHUB_OUTPUT"), `head=${head.sha}\n`);
    summary(`guard bundle: ${git("rev-list", "--count", `${base}..${head.sha}`).stdout.trim()} commit(s) on ${base}, head ${head.sha}`);
    break;
  }
  case "paths": {
    const base = process.argv[3] ?? "";
    const head = process.argv[4] ?? "HEAD";
    // --no-renames: a file moved out of a protected folder is listed under its old path too.
    const diff = git("diff", "--name-only", "--no-renames", `${base}..${head}`);
    if (base === "" || diff.status !== 0) {
      console.error(`guard paths: cannot diff '${base}..${head}': ${diff.stderr}`);
      process.exit(2);
    }
    const touched = protectedPaths(diff.stdout.split("\n").filter((path) => path !== ""));
    if (touched.length > 0) {
      refuse(command, `protected paths changed (spec §6 item 8): ${touched.join(", ")}`);
    }
    summary(`guard paths: no protected path changed in ${base}..${head}`);
    break;
  }
  default:
    console.error(`usage: node scripts/factory/guard.ts sender | bundle <file> <base> | paths <base> [<head>] (got '${command ?? ""}')`);
    process.exit(2);
}
