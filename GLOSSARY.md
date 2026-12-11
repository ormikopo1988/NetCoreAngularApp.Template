# Glossary

Terms the software factory uses.

**Spec**: an issue labelled `agent:implement-spec` that the factory splits into child issues. See [factory decompose](docs/factory-workflows.md#factory-decomposeyml----factory-decompose).

**Child issue**: an issue the split filed, labelled `spec:<n>`. See [factory decompose](docs/factory-workflows.md#factory-decomposeyml----factory-decompose).

**Frontier**: the open queued children whose dependencies are all closed. See [factory queue](docs/factory-workflows.md#factory-queueyml----factory-queue).

**Chain counter**: the spec's `chain:<n>` label, one per build, capped at 12. See [factory queue](docs/factory-workflows.md#factory-queueyml----factory-queue).
