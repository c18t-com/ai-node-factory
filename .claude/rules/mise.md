---
paths:
  - "mise.toml"
  - "**/package.json"
  - "server/go.mod"
  - "buf*.yaml"
  - "scripts/**"
  - ".github/**"
---

# Dependencies: mise

- `mise.toml` is the single source of truth for everything needed to work on the repository: runtimes, package managers, CLIs, linters. Add any new one there, pinned to an exact version (`mise use --pin <tool>@<version>`), in the same PR as the code that needs it.
- Never rely on a global install (`npm install -g`, `brew install`): CI and other contributors only get what `mise.toml` lists.
- Libraries imported by the code stay in their own manifest (`package.json`, `go.mod`…); the tool that installs them goes in `mise.toml`.
- Run commands through mise: `mise run <task>`, otherwise `mise exec -- <command>`.
