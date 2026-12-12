# Glossary

Terms the software factory uses.

**Spec**: an issue labelled `agent:implement-spec` that the factory splits into child issues. See [factory decompose](docs/factory-workflows.md#factory-decomposeyml----factory-decompose).

**Child issue**: an issue the split filed, labelled `spec:<n>`. See [factory decompose](docs/factory-workflows.md#factory-decomposeyml----factory-decompose).

**Claim**: the mark that one factory run holds an issue or PR: the label `agent:in-progress` plus the App's status comment. The run's release takes the label off. See [factory implement](docs/factory-workflows.md#factory-implementyml----factory-implement).

**Frontier**: the open queued children whose dependencies are all closed. See [factory queue](docs/factory-workflows.md#factory-queueyml----factory-queue).

**Chain counter**: the spec's `chain:<n>` label, one per build, capped at 12. See [factory queue](docs/factory-workflows.md#factory-queueyml----factory-queue).

**Parked**: a spec's child that the queue skips until a human re-applies `agent:queued`. A child is parked on `agent:blocked` after a failed build, or on `needs-a-human` after a refusal or the loop cap. See [factory queue](docs/factory-workflows.md#factory-queueyml----factory-queue).

**Retro**: one run per merged factory PR (every PR in month 1, then 1 in 5) that proposes changes to `docs/standards.md` or `AGENTS.md` from what the PR's run and review went through. See [factory retro](docs/factory-retro.md#factory-retroyml----factory-retro).

**Retro PR**: the draft PR a retro opens, labelled `factory:retro` and handed to review; a retro PR never gets a retro of its own. See [factory retro](docs/factory-retro.md#factory-retroyml----factory-retro).

**Loop cap**: the most runs a factory task makes on one issue or PR before it hands it to a human with `needs-a-human` (review 3, implement 2, explore 2). Retro's cap is one run per merged PR; a second one skips, with no label. See [factory implement](docs/factory-workflows.md#factory-implementyml----factory-implement).

**Protected path**: a file or folder no factory run may change, listed in `AGENTS.md` ("Documents to leave alone"); a plain step refuses the push of a commit that touches one, so such a task goes to a human. See [factory implement](docs/factory-workflows.md#factory-implementyml----factory-implement).
