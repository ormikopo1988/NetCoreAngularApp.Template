// Labels a factory run creates when it first applies them (spec §5): the queue's `spec:<n>`, `chain:<n>` and
// `agent:queued` (#39), retro's `factory:retro` (#40). No decisions here.

import { ensureOk, request, type GitHubClient } from "./github.ts";

/** Creates the label when the repository has none by that name (HTTP 422: it exists already). */
export async function ensureLabel(gh: GitHubClient, name: string, description: string): Promise<void> {
  const response = await request(gh, "POST", "/labels", { name, color: "C5DEF5", description });
  if (response.status !== 422) {
    await ensureOk(response, `create label ${name}`);
  }
}
