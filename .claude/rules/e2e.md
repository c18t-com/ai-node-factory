---
paths:
  - "e2e/**"
  - "playwright.config.ts"
  - ".github/workflows/ci.yml"
  - "web/src/lib/{editor,under-way}.ts"
  - "web/src/components/{run-map,workflow-screen}.tsx"
  - "web/src/components/flow/**"
---

# Browser tests: fast, and never by guessing

- CI answers in about 3 minutes. When it takes longer, find what is slow and fix it: never remove a test, loosen it, retry it or raise its timeout to get there.
- Wait for the exact thing the test needs, with `expect(…)` or `expect.poll(…)`. No `waitForTimeout`, except to prove that something does not happen or stays there, and then as short as the proof allows.
- On the canvas, wait with `still(page)`: the page carries `data-moving` while something is under way. New code that moves the canvas, or waits for the server before moving it, goes through `underWay`.
- After a click whose effect goes through the server, wait for that effect before the next action, reload or measure.
- Tests share nothing and run in any order: CI splits them between machines. Only what measures speed goes in `speed.spec.ts`, which runs alone.
- Check in the browser what only a browser shows. Rules and their many cases are tested in Go, which is much faster.
- A test that fails from time to time is a bug: reproduce it, for example by slowing the server down with `page.route`, then fix the cause.
- When the tests outgrow the 3 minutes, add a part to the matrix of `ci.yml`. The job `ci` keeps its name, always runs, and fails unless every other job succeeded.
