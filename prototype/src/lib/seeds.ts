import { tidy, toggle } from "./groups"
import {
  arrange,
  makeCheck,
  makeEdge,
  makeNode,
  newId,
  type Kind,
  type NodeData,
  type Workflow,
} from "./workflow"

function build(
  id: string,
  name: string,
  about: string,
  list: [string, Kind, Partial<NodeData>][],
  links: string[]
): Workflow {
  const nodes = list.map(([nid, kind, data]) =>
    makeNode(kind, { x: 0, y: 0 }, data, nid)
  )
  const edges = links.map((l) => {
    const [from, target] = l.split(" > ")
    const [source, handle = "out"] = from.split(".")
    return makeEdge(source, handle, target)
  })
  return { id, name, about, nodes: arrange(nodes, edges), edges }
}

export const blankWorkflow = () =>
  build(
    newId(),
    "New workflow",
    "",
    [
      ["idea", "start", {}],
      ["first", "step", { name: "First step" }],
      ["done", "end", {}],
    ],
    ["idea > first", "first > done"]
  )

const areas = [
  ["Discovery", "Interview notes", "Problem statement", "Success measures"],
  ["Scope", "Must have list", "Out of scope list", "Milestones"],
  ["Data model", "New tables", "Migration", "Indexes"],
  ["API", "Endpoints", "Validation", "Error answers"],
  ["Permissions", "Roles", "Access rules", "Audit trail"],
  ["Design", "Wireframes", "Final screens", "Empty states"],
  ["Checkout page", "Layout", "Form", "Totals"],
  ["Account page", "Order list", "Order details", "Reorder"],
  ["Mobile app", "Navigation", "Offline mode", "Notifications"],
  ["Emails", "Templates", "Translations", "Sending rules"],
  ["Performance", "Measures", "Caching", "Image sizes"],
  ["Accessibility", "Keyboard", "Contrast", "Screen readers"],
  ["Documentation", "User guide", "API reference", "Changelog"],
  ["Monitoring", "Alerts", "Dashboards", "Runbook"],
]

/** One folded group per area of the stress test. */
export function groupAreas(w: Workflow): Workflow {
  const open = tidy({
    ...w,
    groups: areas
      .map(([name], i) => ({
        id: `area${i}`,
        name,
        folded: false,
        nodes: w.nodes
          .map((n) => n.id)
          .filter((id) => id.replace(/^[a-z]+/, "") === `${i}`),
        box: { x: 0, y: 0, w: 0, h: 0 },
      }))
      .filter((g) => g.nodes.length > 0),
  })
  const folded = (open.groups ?? []).reduce((g, { id }) => toggle(g, id), open)
  return { ...w, ...tidy(folded) }
}

/** More than a hundred steps, to see how the interface copes with quantity. */
export function hugeWorkflow(): Workflow {
  const quiet = { questions: false, commands: "allow" as const, heavy: true }
  const list: [string, Kind, Partial<NodeData>][] = [["idea", "start", {}]]
  const links: string[] = []
  let last = "idea"
  areas.forEach(([area, small, large, extra], i) => {
    const id = (part: string) => `${part}${i}`
    const lower = area.toLowerCase()
    list.push(
      [
        id("plan"),
        "step",
        {
          ...quiet,
          name: `Plan: ${lower}`,
          prompt: `List what the request changes in: ${lower}.`,
          document: `plans/${lower.replace(/ /g, "-")}.md`,
        },
      ],
      [
        id("size"),
        "decision",
        {
          name: `${area}: how much?`,
          doubt: i % 5 === 4 ? "ask" : "never",
          branches: [
            {
              id: "some",
              label: small,
              when: `only ${small.toLowerCase()} change`,
            },
            {
              id: "lots",
              label: large,
              when: `${large.toLowerCase()} must be redone`,
            },
            {
              id: "none",
              label: "Nothing",
              when: "this area is not concerned",
            },
          ],
        },
      ],
      [
        id("some"),
        "step",
        { ...quiet, name: small, prompt: `Prepare: ${small.toLowerCase()}.` },
      ],
      [
        id("lots"),
        "step",
        { ...quiet, name: large, prompt: `Prepare: ${large.toLowerCase()}.` },
      ],
      [
        id("extra"),
        "step",
        {
          ...quiet,
          name: extra,
          prompt: `Complete with: ${extra.toLowerCase()}.`,
        },
      ],
      [
        id("check"),
        "check",
        {
          name: `${area}: checks`,
          checks: [
            makeCheck("npm run lint", "Lint"),
            makeCheck(`npm test -- ${lower.replace(/ /g, "-")}`, "Tests"),
          ],
        },
      ],
      [
        id("review"),
        "step",
        {
          ...quiet,
          name: `Review: ${lower}`,
          prompt: "Review the change against the request.",
          files: "none",
        },
      ]
    )
    links.push(
      `${last} > ${id("plan")}`,
      `${id("plan")} > ${id("size")}`,
      `${id("size")}.some > ${id("some")}`,
      `${id("size")}.lots > ${id("lots")}`,
      `${id("size")}.none > ${id("review")}`,
      `${id("some")} > ${id("extra")}`,
      `${id("lots")} > ${id("extra")}`,
      `${id("extra")} > ${id("check")}`,
      `${id("check")}.pass > ${id("review")}`,
      `${id("check")}.fail > ${id("extra")}`
    )
    last = id("review")
    if (i % 4 === 3) {
      list.push([id("ok"), "approval", { name: `Approve: ${lower}` }])
      links.push(`${last} > ${id("ok")}`, `${id("ok")}.no > ${id("plan")}`)
      last = `${id("ok")}.yes`
    }
  })
  list.push(
    ["bugs", "workflow", { name: "Fix what is left", workflow: "bug" }],
    ["ship", "workflow", { name: "Ship it", workflow: "release" }],
    ["done", "end", { name: "Live" }]
  )
  links.push(`${last} > bugs`, "bugs > ship", "ship > done")
  return groupAreas(
    build(
      "huge",
      "Whole product (stress test)",
      "More than a hundred steps, to test quantity",
      list,
      links
    )
  )
}

export const seedWorkflows = (): Workflow[] => [
  build(
    "feature",
    "Feature to PR",
    "From a rough idea to a reviewed pull request",
    [
      ["idea", "start", { expects: ["the goal", "who it is for"] }],
      [
        "refine",
        "step",
        {
          name: "Refinement",
          prompt: "Clarify the request. Ask when a product rule is missing.",
          files: "none",
          commands: "never",
        },
      ],
      [
        "kind",
        "decision",
        {
          name: "What kind of change?",
          branches: [
            {
              id: "small",
              label: "Small change",
              when: "typo, wording, label, color or a one line fix",
            },
            {
              id: "ui",
              label: "Touches the interface",
              when: "adds or changes a screen, page, button or form",
            },
            {
              id: "rules",
              label: "Changes the rules",
              when: "payment, price, discount, permission or stock rules",
            },
          ],
        },
      ],
      [
        "design",
        "step",
        {
          name: "Design",
          prompt: "Mock the screen before coding it.",
          files: "some",
          paths: ["design/checkout.html"],
          document: "design/checkout.html",
          commands: "never",
          questions: false,
        },
      ],
      [
        "spec",
        "step",
        {
          name: "Specification",
          prompt: "Write the rules and their scenarios.",
          files: "some",
          paths: ["specs/checkout.md"],
          document: "specs/checkout.md",
          commands: "never",
          questions: false,
        },
      ],
      [
        "ok",
        "approval",
        { name: "Approve the plan", checklist: ["The scope is right"] },
      ],
      [
        "impl",
        "step",
        {
          name: "Implementation",
          prompt: "Implement test first, smallest change that works.",
          questions: false,
        },
      ],
      [
        "tests",
        "check",
        {
          name: "Ready to review?",
          order: "all",
          checks: [
            { id: "types", name: "Types", run: "npm run typecheck" },
            { id: "lint", name: "Lint", run: "npm run lint", optional: true },
            { id: "tests", name: "Tests", run: "npm test" },
          ],
        },
      ],
      [
        "review",
        "step",
        {
          name: "Review",
          prompt: "Review the change against the request.",
          files: "none",
          commands: "never",
          questions: false,
        },
      ],
      ["pr", "end", { name: "Pull request" }],
    ],
    [
      "idea > refine",
      "refine > kind",
      "kind.small > impl",
      "kind.ui > design",
      "kind.rules > spec",
      "design > ok",
      "spec > ok",
      "ok.yes > impl",
      "ok.no > refine",
      "impl > tests",
      "tests.pass > review",
      "tests.fail > impl",
      "review > pr",
    ]
  ),
  build(
    "bug",
    "Bug fix",
    "Reproduce first, then fix the cause",
    [
      ["idea", "start", { name: "Bug report" }],
      [
        "repro",
        "step",
        {
          name: "Reproduce",
          prompt: "Write a failing test that shows the bug.",
          questions: false,
        },
      ],
      [
        "found",
        "check",
        {
          name: "Reproduced?",
          checks: [{ id: "repro", name: "New test", run: "npm test -- repro" }],
          max: 2,
        },
      ],
      [
        "fix",
        "step",
        {
          name: "Fix",
          prompt: "Fix the root cause, not the symptom.",
          questions: false,
        },
      ],
      [
        "more",
        "step",
        {
          name: "Ask for details",
          prompt: "Ask what is missing to reproduce.",
          commands: "never",
        },
      ],
      ["pr", "end", { name: "Pull request" }],
    ],
    [
      "idea > repro",
      "repro > found",
      "found.pass > fix",
      "found.fail > more",
      "more > repro",
      "fix > pr",
    ]
  ),
  build(
    "release",
    "Release",
    "Changelog, version and tag",
    [
      ["idea", "start", { name: "Request" }],
      [
        "notes",
        "step",
        {
          name: "Release notes",
          prompt: "Summarize what was merged since the last tag.",
          document: "CHANGELOG.md",
          commands: "allow",
          questions: false,
        },
      ],
      ["ok", "approval", { name: "Approve the notes" }],
      [
        "tag",
        "step",
        {
          name: "Tag the version",
          prompt: "Create and push the tag.",
          questions: false,
        },
      ],
      ["end", "end", { name: "Released" }],
    ],
    ["idea > notes", "notes > ok", "ok.yes > tag", "ok.no > notes", "tag > end"]
  ),
  hugeWorkflow(),
]
