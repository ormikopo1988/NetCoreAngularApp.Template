// The issue a factory PR closes, read for the review and retro tasks (spec §5). Whether its text reaches the agent
// is review.ts specFile's decision, behind tests.

import { findIssueText, readTextHistory, type GitHubClient } from "./github.ts";
import { parseChildHeader } from "./queue.ts";
import type { LinkedIssue } from "./review.ts";

/** The issue with every editor of its text; when it opens with a spec's child lines, that spec too (its `parent`). */
export async function readLinkedIssue(gh: GitHubClient, issueNumber: number): Promise<LinkedIssue | undefined> {
  const issue = await readWithEditors(gh, issueNumber);
  const spec = issue === undefined || issue.isPullRequest ? undefined : parseChildHeader(issue.body)?.spec;
  return issue === undefined || spec === undefined ? issue : { ...issue, parent: await readWithEditors(gh, spec) };
}

async function readWithEditors(gh: GitHubClient, issueNumber: number): Promise<LinkedIssue | undefined> {
  const issue = await findIssueText(gh, issueNumber);
  if (issue === undefined) {
    return undefined;
  }
  // No trigger label on these issues approves their text: only who edited it matters (specFile).
  const history = await readTextHistory(gh, issueNumber, "");
  return { ...issue, editorIds: history.edits.map((e) => e.editorId), historyComplete: history.complete };
}
