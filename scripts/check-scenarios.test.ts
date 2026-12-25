import { expect, test } from "vitest"
import { check } from "./check-scenarios.ts"

const spec = {
  capability: "run-view",
  text: "### Requirement: Follow\nSHALL\n\n#### Scenario: Following\n#### Scenario: Moved\n",
}
const tasks = (box: string) =>
  `- [${box}] 1.1 Map (2 tests)\n  - \`run-view\`: Follow\n`
const both = [
  { title: "run-view: Following", passed: true },
  { title: "run-view: Moved", passed: true },
]
const change = (box: string, tests = both) =>
  check({ specs: [], changes: [{ specs: [spec], tasks: tasks(box) }], tests })

test("a ticked task needs a passing test for each scenario", () => {
  expect(change("x")).toEqual([])
  expect(change("x", [both[0]])).toEqual([
    "Scenario without a passing test: run-view: Moved",
  ])
  expect(change("x", [both[0], { ...both[1], passed: false }])).toHaveLength(1)
})

test("a task that is not ticked needs none yet", () => {
  expect(change(" ", [])).toEqual([])
})

test("a test cannot name a scenario that does not exist", () => {
  const typo = { title: "run-view: Folowing", passed: true }
  const other = { title: "runview: Following", passed: true }
  expect(change(" ", [typo, other])).toEqual([
    "Test of an unknown scenario: run-view: Folowing",
    "Test of an unknown scenario: runview: Following",
  ])
  expect(change(" ", [{ title: "an ordinary test", passed: true }])).toEqual([])
})

test("every requirement belongs to a task that names it right", () => {
  const change = {
    specs: [spec],
    tasks: "- [ ] 1.1 Map\n  - `run-view`: Folow",
  }
  expect(check({ specs: [], changes: [change], tests: [] })).toEqual([
    "Unknown requirement in tasks: run-view: Folow",
    "Requirement without a task: run-view: Follow",
  ])
})

test("a spec in force needs all its tests", () => {
  expect(check({ specs: [spec], changes: [], tests: [] })).toHaveLength(2)
  expect(check({ specs: [spec], changes: [], tests: both })).toEqual([])
})
