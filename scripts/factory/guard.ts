// Trust guards run as plain workflow steps (spec §6, §7 step 14); the decisions live in decisions.ts.
//
//   node scripts/factory/guard.ts sender        sender of the event in FACTORY_TRUSTED_IDS, or the App's bot
//                                               (FACTORY_APP_BOT_ID) handing its own PR to review; output
//                                               go=true|false. Runs before any token exists, so a refused run writes nothing.
//   node scripts/factory/guard.ts paths <base>  commits <base>..HEAD change no protected path, else fail.
//                                               Run right before every push (spec §6 item 8). Needs GIT_BIN, an
//                                               absolute path (no lookup through PATH, which the agent shared).
//
// Reads the event from GITHUB_EVENT_PATH: any event type, since every one carries `sender`.

import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { protectedPaths, senderGate } from "./decisions.ts";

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

const command = process.argv[2];
switch (command) {
  case "sender": {
    const event = JSON.parse(readFileSync(env("GITHUB_EVENT_PATH"), "utf8")) as {
      sender: { id: number };
      label?: { name: string };
      pull_request?: { user: { id: number } };
    };
    // Unset variables read as empty: nobody trusted, and no hand-off from the App's bot.
    const decision = senderGate(
      { senderId: event.sender.id, label: event.label?.name, pullRequestAuthorId: event.pull_request?.user.id },
      process.env["FACTORY_TRUSTED_IDS"] ?? "",
      process.env["FACTORY_APP_BOT_ID"] ?? "",
    );
    appendFileSync(env("GITHUB_OUTPUT"), `go=${String(decision.go)}\n`);
    summary(decision.go ? `gate: sender ${event.sender.id} trusted` : `gate: refused, ${decision.reason}; nothing written`);
    break;
  }
  case "paths": {
    const base = process.argv[3] ?? "";
    // --no-renames: a file moved out of a protected folder is listed under its old path too.
    const diff = spawnSync(env("GIT_BIN"), ["diff", "--name-only", "--no-renames", `${base}..HEAD`], { encoding: "utf8" });
    if (base === "" || diff.status !== 0) {
      console.error(`guard paths: cannot diff '${base}..HEAD': ${diff.stderr}`);
      process.exit(2);
    }
    const touched = protectedPaths(diff.stdout.split("\n").filter((path) => path !== ""));
    if (touched.length > 0) {
      summary(`guard paths: push refused, protected paths changed (spec §6 item 8): ${touched.join(", ")}`);
      console.log("::error::push refused: the commits change protected paths");
      process.exit(1);
    }
    summary(`guard paths: no protected path changed since ${base}`);
    break;
  }
  default:
    console.error(`usage: node scripts/factory/guard.ts sender | paths <base> (got '${command ?? ""}')`);
    process.exit(2);
}
