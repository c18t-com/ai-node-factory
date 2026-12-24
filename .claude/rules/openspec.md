# OpenSpec workflow

`openspec/specs/` is the source of truth for what the product does. Every feature or behavior change goes through an OpenSpec change, however small.

1. **Propose** with `openspec-propose`, before writing any code. State modified or removed requirements explicitly.
2. **Wait for the user to approve the proposal.** No implementation before that.
3. **Implement** with `openspec-apply-change`. If the plan turns out wrong, revise it with `openspec-update-change` instead of drifting from it.
4. **Archive** with `openspec-archive-change` in the PR that completes the last task, before it is merged.

No change needed when behavior stays the same: refactoring, tooling, CI, dependencies, documentation, or a bug fix that restores what a spec already says.

Do not edit the `openspec*` skills: `openspec update` overwrites them.
