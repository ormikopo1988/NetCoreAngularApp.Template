// Spec §5 "Retro" (#40), read off .github/workflows/factory-retro.yml: what lives in YAML, not in retro.ts. The
// guards every factory workflow shares (sender gate, no ${{ }} in run:, credentials, the token split, guard.ts paths
// before the push) are checked in workflows.test.ts. Line-based, like it.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const yaml = readFileSync(new URL("../../.github/workflows/factory-retro.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");

/** The step whose `- name:` is `name`, up to the next step or job. */
function step(name: string): string {
  const start = yaml.indexOf(`- name: ${name}\n`);
  assert.ok(start >= 0, `no step '${name}'`);
  const rest = yaml.slice(start + 1);
  const end = rest.search(/\n {6}- name: |\n {2}[a-z-]+:\n/);
  return end === -1 ? rest : rest.slice(0, end);
}

/**
 * A merged PR the App wrote in this repository, not a retro PR: the only closes that start a run. The author is
 * compared as text: an unset FACTORY_APP_BOT_ID matches nothing (fromJSON would fail the run), and another bot's
 * PR (Dependabot) never takes the group's one pending place from a factory retro.
 */
const RELEVANT =
  "github.event.pull_request.merged == true && github.event.pull_request.head.repo.full_name == github.repository && " +
  "format('{0}', github.event.pull_request.user.id) == vars.FACTORY_APP_BOT_ID && " +
  "!contains(github.event.pull_request.labels.*.name, 'factory:retro')";

describe("factory-retro.yml (spec §5 Retro)", () => {
  test("starts on a closed PR; only a merged in-repo App PR without factory:retro runs, the rest skip in a group of their own", () => {
    assert.match(yaml, /^on:\n {2}pull_request:\n {4}types: \[closed\]\n/m);
    assert.ok(yaml.includes(`\n    if: ${RELEVANT}\n`), "the claim job's if");
    assert.ok(
      yaml.includes(`\n  group: \${{ (${RELEVANT}) && 'factory-retro' || format('factory-skipped-{0}', github.run_id) }}\n  cancel-in-progress: false\n`),
      "one retro at a time repository-wide (spec: group retro); other closes never queue behind it",
    );
  });

  test("the claim job reads the default branch, which holds the merge, not the PR's merge ref", () => {
    assert.match(step("Checkout default branch"), /ref: \$\{\{ github\.event\.repository\.default_branch \}\}\n\s+fetch-depth: 0\n/);
  });

  test("the claim reads FACTORY_APP_BOT_ID (factory PRs are the App's) and the merger's trust (spec §6 item 2)", () => {
    const claim = step("Claim");

    assert.match(claim, /FACTORY_APP_BOT_ID: \$\{\{ vars\.FACTORY_APP_BOT_ID \}\}/);
    assert.match(claim, /FACTORY_TRUSTED_IDS: \$\{\{ vars\.FACTORY_TRUSTED_IDS \}\}/);
    assert.match(claim, /node scripts\/factory\/retro-step\.ts claim/);
  });

  test("the claim job's token can comment on the PR: a PR comment needs pull-requests write, not issues write (#40 proof run)", () => {
    const claimJob = yaml.slice(yaml.indexOf("\n  claim:\n"), yaml.indexOf("\n  agent:\n"));
    const token = claimJob.slice(claimJob.indexOf("- name: Mint App token"));

    assert.match(token, /permission-pull-requests: write\n/);
  });

  test("transcripts of the build and review runs the code named go in with the input files", () => {
    const download = step("Download transcripts");

    assert.match(download, /RUNS: \$\{\{ steps\.inputs\.outputs\.runs \}\}/);
    assert.match(download, /gh run download "\$id"/);
    assert.match(download, /--dir "\$RUNNER_TEMP\/factory-input\/transcripts\/\$id"/);
    assert.doesNotMatch(download, /agent-inputs|agent-output|\|\| true/);
  });

  test("the agent runs the retro prompt and schema, and may end with no commit (status none)", () => {
    const agent = step("Agent step");

    assert.match(agent, /prompt-file: scripts\/factory\/prompts\/retro\.md\n/);
    assert.match(agent, /schema-file: scripts\/factory\/schemas\/retro\.schema\.json\n/);
    assert.match(agent, /commit-required: 'false'\n/);
  });

  test("bundle, push and PR only on a proposed answer; the retro paths check runs before the push, beside guard.ts paths", () => {
    for (const name of ["Verify bundle", "Push branch", "Open draft retro PR and hand to review"]) {
      assert.match(step(name), /if: needs\.agent\.result == 'success' && steps\.answer\.outputs\.status == 'proposed'\n/, name);
    }
    const push = step("Push branch").split("run: |")[1] ?? "";
    const pushAt = push.search(/\spush\s/);
    assert.ok(push.indexOf("retro-step.ts paths") >= 0 && push.indexOf("retro-step.ts paths") < pushAt, "retro paths before push");
    assert.ok(push.indexOf("guard.ts paths") >= 0 && push.indexOf("guard.ts paths") < pushAt, "guard.ts paths before push");
  });

  test("the release comments on the source PR whatever happened", () => {
    const release = step("Release");

    assert.match(release, /if: always\(\)\n/);
    assert.match(release, /PR_NUMBER: \$\{\{ steps\.pr\.outputs\.pr-number \}\}/);
    // Set by the push step only after the push: a re-run must delete the branch first (the push is never forced).
    assert.match(release, /PUSHED_BRANCH: \$\{\{ steps\.push\.outputs\.branch \}\}/);
    const push = step("Push branch");
    assert.match(push, /id: push\n/);
    assert.match(push, /\n {10}echo "branch=\$BRANCH" >> "\$GITHUB_OUTPUT"\n/);
    assert.match(release, /node scripts\/factory\/retro-step\.ts release/);
  });
});
