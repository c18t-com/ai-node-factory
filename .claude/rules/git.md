# Git: trunk-based

- `main` is the only permanent branch and is always shippable. No `develop`, `release/*` or `hotfix/*`.
- No direct commit on `main`: every change goes through a `<type>/<slug>` branch created from `main` (`feat/`, `fix/`, `docs/`, `refactor/`, `chore/`).
- Branch names, commits and pull requests are in English, even when the conversation is not.
- A branch covers a single topic and lives two days at most. Split a longer topic into several shippable branches.
- Update a branch by rebasing it onto `main`, never by merging `main` into it.
- A branch enters `main` through a PR that is up to date with `main`, squash merged, then the branch is deleted.
- Right after opening a PR, run `gh pr merge --auto --squash`: GitHub merges it once the checks pass. Not for a release PR, which publishes a version: a person decides.
- The PR title becomes the commit message: Conventional Commits (`feat: …`, `fix: …`).
- After cloning, run `mise run hooks`: the git hooks refuse commits and pushes on `main`.
- Write the PR body by filling in `.github/pull_request_template.md`, including when it is created with `gh`.
