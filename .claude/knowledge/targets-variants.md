# Targets & variants

The target/variant model and the build-for-all rule: a shared-code change can break another target's build even when the in-scope one is green.

Not applicable: one deployable - the Api publishes with the Angular build in `wwwroot` to one App Service; environments differ by configuration only (`AZURE_ENV_NAME`). Build-for-all still holds: Domain/Application are shared by Api, Migrations and every test project - the solution build (verification-tooling) covers them.
