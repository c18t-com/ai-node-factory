import { globSync, readFileSync } from "node:fs"
import { basename, dirname } from "node:path"
import { check } from "./check-scenarios.ts"

const read = (path: string) => readFileSync(path, "utf8")
const specs = (pattern: string) =>
  globSync(pattern).map((path) => ({
    capability: basename(dirname(path)),
    text: read(path),
  }))

type Suite = {
  suites?: Suite[]
  specs?: { title: string; ok: boolean; tests: { status: string }[] }[]
}
const inside = (s: Suite): NonNullable<Suite["specs"]> => [
  ...(s.specs ?? []),
  ...(s.suites ?? []).flatMap(inside),
]
const unit = JSON.parse(read("reports/vitest.json")) as {
  testResults: { assertionResults: { title: string; status: string }[] }[]
}
/** CI shares the tests between machines, each with its report. */
const browser = globSync("reports/**/playwright.json").map(
  (path) => JSON.parse(read(path)) as Suite
)

/** Go writes `TestName/capability:_Scenario` for a subtest. */
const go = read("reports/go.jsonl")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line) as { Action: string; Test?: string })
  .filter((t) => t.Test?.includes("/") && /^(pass|fail|skip)$/.test(t.Action))
  .map((t) => ({
    title: t.Test!.slice(t.Test!.indexOf("/") + 1).replaceAll("_", " "),
    passed: t.Action === "pass",
  }))

/** Claude Code writes `(pass) capability: Scenario [12ms]` for a test of the module of the plugin. */
const plugin = [
  ...read("reports/plugin.log").matchAll(/^\((pass|fail)\) (.+) \[.*\]$/gm),
].map(([, how, title]) => ({ title, passed: how === "pass" }))

const errors = check({
  specs: specs("openspec/specs/*/spec.md"),
  changes: globSync("openspec/changes/*/tasks.md").map((path) => ({
    specs: specs(`${dirname(path)}/specs/*/spec.md`),
    tasks: read(path),
  })),
  tests: [
    ...go,
    ...plugin,
    ...unit.testResults
      .flatMap((f) => f.assertionResults)
      .map((t) => ({ title: t.title, passed: t.status === "passed" })),
    ...browser.flatMap(inside).map((t) => ({
      title: t.title,
      passed: t.ok && t.tests.every((x) => x.status === "expected"),
    })),
  ],
})
for (const e of errors) console.error(e)
console.log(errors.length ? `${errors.length} problems` : "Scenarios: ok")
process.exitCode = errors.length ? 1 : 0
