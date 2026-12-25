---
paths:
  - "openspec/**"
  - "web/**"
  - "server/**"
  - "proto/**"
  - "plugin/**"
  - "e2e/**"
---

# OpenSpec workflow

`openspec/specs/` is the source of truth for what the product does. Every feature or behavior change goes through an OpenSpec change, however small.

1. **Propose** with `openspec-propose`, before writing any code. State modified or removed requirements explicitly.
2. **Wait for the user to approve the proposal.** No implementation before that.
3. **Implement** with `openspec-apply-change`. If the plan turns out wrong, revise it with `openspec-update-change` instead of drifting from it.
4. **Archive** with `openspec-archive-change` in the PR that completes the last task, before it is merged.

## Every scenario has its test

- Each `#### Scenario` is checked by at least one automated test, whose title is `<capability>: <scenario name>`. Write scenarios that a test can decide: exact trigger, exact outcome.
- The test checks every THEN and AND of its scenario through what the user or Claude sees, not through internals.
- `tasks.md` pairs each requirement with its tests. A task is done only when they pass.
- CI fails on a scenario without a test once its task is ticked, and on a test naming a scenario that no longer exists.
- Changing a scenario changes its test in the same PR. Never loosen a test to make it pass.

No change needed when behavior stays the same: refactoring, tooling, CI, dependencies, documentation, or a bug fix that restores what a spec already says.

Do not edit the `openspec*` skills: `openspec update` overwrites them.
