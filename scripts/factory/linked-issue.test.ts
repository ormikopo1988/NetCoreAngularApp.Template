// The review and retro workflows' "Input files" step (#158), read off the YAML: linked-issue.ts and specFile trust a
// child the App filed only when the step names the App's bot.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readLinkedIssue } from "./linked-issue.ts";

describe("the linked issue's reader", () => {
  for (const task of ["review", "retro"]) {
    test(`factory-${task}.yml hands it the App's bot id`, () => {
      const yaml = readFileSync(new URL(`../../.github/workflows/factory-${task}.yml`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
      const step = yaml.split(/^ {6}- name: /m).find((text) => text.includes(`node scripts/factory/${task}-step.ts inputs`));

      assert.match(step ?? "", /^ {10}FACTORY_APP_BOT_ID: \$\{\{ vars\.FACTORY_APP_BOT_ID \}\}$/m);
    });
  }

  test("reads a child's spec too, with the editors of both", async (t) => {
    const bodies: Record<number, string> = {
      29: "Part of #12\nPosition: 1 of 1\nDepends on: none\nShape: x\n\nAdd paging.",
      12: "The spec.",
    };
    t.mock.method(globalThis, "fetch", (url: string, init?: { body?: string }) => {
      if (url.endsWith("/graphql")) {
        const { variables } = JSON.parse(init?.body ?? "{}") as { variables: { number: number } };
        const edit = { editor: { databaseId: variables.number * 100 }, editedAt: "2026-12-12T00:00:00Z" };
        const history = { userContentEdits: { totalCount: 1, nodes: [edit] }, timelineItems: { totalCount: 0, nodes: [] } };
        return Promise.resolve(Response.json({ data: { repository: { issueOrPullRequest: history } } }));
      }
      const number = Number(url.split("/").at(-1));
      return Promise.resolve(Response.json({ id: 1, user: { id: number }, state: "open", title: `t${number}`, body: bodies[number], labels: [] }));
    });
    const gh = { repo: "o/r", token: "t", apiUrl: "https://api.test", graphqlUrl: "https://api.test/graphql" };

    const issue = await readLinkedIssue(gh, 29);

    assert.deepEqual([issue?.authorId, issue?.editorIds], [29, [2900]]);
    assert.deepEqual([issue?.parent?.authorId, issue?.parent?.body, issue?.parent?.editorIds], [12, "The spec.", [1200]]);
  });
});
