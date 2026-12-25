import { expect, test } from "vitest"
import { improve } from "./assistant"
import type { Graph } from "./groups"
import { blankWorkflow, seedWorkflows } from "./seeds"
import { problems } from "./workflow"

const names = (g: Graph) => g.nodes.map((n) => n.data.name)
const leads = (g: Graph, from: string, handle: string) => {
  const id = (name: string) => g.nodes.find((n) => n.data.name === name)!.id
  const edge = g.edges.find(
    (e) => e.source === id(from) && e.sourceHandle === handle
  )
  return g.nodes.find((n) => n.id === edge?.target)?.data.name
}

test.each([
  "Build my feature, run the tests, make sure the tests are good, etc.",
  "J'aimerais que mon workflow crée ma feature, joue les tests, s'assure que les tests soient bien faits, etc.",
])("a description becomes a complete workflow: %s", (said) => {
  const { graph } = improve(blankWorkflow(), said)
  expect(problems(graph!, [])).toEqual([])
  expect(leads(graph!, "Build the feature", "out")).toBe("Do the tests pass?")
  expect(leads(graph!, "Do the tests pass?", "pass")).toBe(
    "Are the tests good enough?"
  )
  expect(leads(graph!, "Do the tests pass?", "fail")).toBe("Build the feature")
  expect(leads(graph!, "Are the tests good enough?", "weak")).toBe(
    "Build the feature"
  )
})

test("the discussion goes on without losing what the user did", () => {
  let g = improve(blankWorkflow(), "Build a feature and run the tests").graph!
  g = {
    ...g,
    nodes: g.nodes.map((n) =>
      n.data.name === "Build the feature"
        ? { ...n, data: { ...n.data, name: "Code it", prompt: "My words" } }
        : n
    ),
  }
  g = improve(g, "Ask for my approval before the end").graph!
  expect(leads(g, "Do the tests pass?", "pass")).toBe("Your approval")
  g = improve(g, "add a step to translate the texts after Code it").graph!
  expect(leads(g, "Code it", "out")).toBe("Translate the texts")
  g = improve(g, "Renomme Code it en Développement, essaie 5 fois").graph!
  expect(names(g)).toContain("Développement")
  expect(g.nodes.find((n) => n.data.kind === "check")!.data.max).toBe(5)
  g = improve(g, "supprime Translate the texts").graph!
  expect(leads(g, "Développement", "out")).toBe("Do the tests pass?")
  expect(
    g.nodes.find((n) => n.data.name === "Développement")!.data.prompt
  ).toBe("My words")
  expect(problems(g, [])).toEqual([])
})

test("works on an existing workflow, whatever path leads there", () => {
  const feature = seedWorkflows()[0]
  const { graph } = improve(feature, "Write the tests first")
  expect(problems(graph!, [])).toEqual([])
  const id = graph!.nodes.find((n) => n.data.name === "Write the tests")!.id
  expect(graph!.edges.filter((e) => e.target === id).length).toBe(2)
  expect(leads(graph!, "Write the tests", "out")).toBe("Implementation")
})

test("talks about the selected step, and says when it does not understand", () => {
  const g = improve(blankWorkflow(), "Build a feature").graph!
  const build = g.nodes.find((n) => n.data.kind === "step")!
  const told = improve(g, "Never touch the legacy folder", build.id).graph!
  expect(told.nodes.find((n) => n.id === build.id)!.data.prompt).toContain(
    "legacy folder"
  )
  const lost = improve(g, "Make me a coffee")
  expect(lost.graph).toBeUndefined()
  expect(lost.reply).toContain("did not understand")
})
