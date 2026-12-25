import { makeRoom, settle, tidy, type Graph } from "./groups"
import {
  connect,
  loops,
  makeCheck,
  makeNode,
  nodeHeight,
  nodeWidth,
  outputs,
  type FlowNode,
  type Kind,
  type NodeData,
  type Workflow,
} from "./workflow"

/**
 * Stand-in for Claude in the builder: turns what the user asks into changes to the workflow.
 * shortcut: it knows a fixed list of requests, in English and French. The real session replaces it.
 */

export type Change = {
  kind: "added" | "changed" | "removed"
  id: string
  name: string
}
export type Message = {
  from: "you" | "claude"
  text: string
  changes?: Change[]
}

/** Lowercase, without accents, and as long as the original so that positions match. */
const plain = (text: string) =>
  [...text.normalize("NFC")]
    .map((c) => c.normalize("NFD")[0].toLowerCase())
    .join("")

type Part = {
  id: string
  kind: Kind
  /** what the user says for it, also how an existing step is recognized */
  words: RegExp
  data: Partial<NodeData>
  /** offered when the workflow does not have it */
  offer?: string
}

const step = (name: string, prompt: string, more: Partial<NodeData> = {}) => ({
  name,
  prompt,
  questions: false,
  ...more,
})

/** In the order they usually happen. */
const parts: Part[] = [
  {
    id: "clarify",
    kind: "step",
    words: /clarif|refine|(ask|pose)\w*[^,.;]{0,12} questions/,
    data: step(
      "Clarify the request",
      "Ask what is missing before anything else.",
      { questions: true }
    ),
  },
  {
    id: "reproduce",
    kind: "step",
    words: /reproduc|reprodui/,
    data: step(
      "Reproduce the bug",
      "Write a failing test that shows the problem."
    ),
  },
  {
    id: "design",
    kind: "step",
    words: /mock-?up|maquette|wireframe|\bdesign/,
    data: step("Design the screen", "Mock the screen before coding it.", {
      document: "design/screen.html",
    }),
  },
  {
    id: "plan",
    kind: "step",
    words: /\bplans?\b|\bspec/,
    data: step(
      "Write the plan",
      "List the changes to make, file by file, without coding.",
      { document: "plans/plan.md" }
    ),
  },
  {
    id: "approval",
    kind: "approval",
    words:
      /approv|sign.?off|\bmy ok\b|ask me before|demande.moi|mon accord|ma validation|je valide/,
    data: { name: "Your approval" },
    offer: "Ask for my approval before the end",
  },
  {
    id: "write-tests",
    kind: "step",
    words:
      /(writ|add|creat|cree|ecri|ajout)\w*[^,.;]{0,14}\btests?\b|\btdd\b|tests? first|tests? d'abord/,
    data: step(
      "Write the tests",
      "Write the tests that describe the request. They must fail for now."
    ),
    offer: "Write the tests first",
  },
  {
    id: "fix",
    kind: "step",
    words: /\bfix|corrig|\bbug/,
    data: step("Fix the bug", "Fix the root cause, not the symptom."),
  },
  {
    id: "build",
    kind: "step",
    words:
      /\bbuild|implement|develop|feature|fonctionnalit|(write|ecri\w*)[^,.;]{0,8} code/,
    data: step(
      "Build the feature",
      "Build what the request asks, with the smallest change that works.",
      { questions: true }
    ),
  },
  {
    id: "run-tests",
    kind: "check",
    words:
      /(run|play|pass|jou|lanc|execut)\w*[^,.;]{0,14}\btests?\b|\btests? (pass|run)|(npm|pnpm|yarn)( run)? test/,
    data: { name: "Do the tests pass?" },
    offer: "Run the tests",
  },
  {
    id: "good-tests",
    kind: "decision",
    words:
      /\btests?\b[^.;]{0,30}(bien (faits?|ecrits?)|\bwell\b|\bgood|qualit|solid|relevant|pertinent|cover|couvr|meaningful)|(qualit\w*|review|relis|relire)[^,.;]{0,14}\btests\b/,
    data: {
      name: "Are the tests good enough?",
      doubt: "never",
      looksAt: ["request", "previous", "files"],
      guidance:
        "Every rule of the request needs a test that fails when the rule is broken.",
      branches: [
        {
          id: "good",
          label: "Good tests",
          when: "every rule of the request has a test that would catch a mistake",
        },
        {
          id: "weak",
          label: "Too weak",
          when: "a rule has no test, or a test passes whatever the code does",
        },
      ],
    },
    offer: "Make sure the tests are good",
  },
  {
    id: "lint",
    kind: "check",
    words: /\blint|typecheck|\btypes\b/,
    data: {
      name: "Is the code clean?",
      checks: [
        { id: "lint", name: "Lint", run: "npm run lint" },
        { id: "types", name: "Types", run: "npm run typecheck" },
      ],
    },
    offer: "Run lint",
  },
  {
    id: "security",
    kind: "step",
    words: /secur/,
    data: step(
      "Check the security",
      "Look for leaked secrets, missing access checks and unsafe input."
    ),
    offer: "Check the security",
  },
  {
    id: "review",
    kind: "step",
    words:
      /review(?!\w* (the |my )?tests)|relecture|\brelis|\brelire|\brevue\b/,
    data: step(
      "Review the change",
      "Review the change against the request, and fix what is off.",
      { context: "fresh" }
    ),
    offer: "Review the change",
  },
  {
    id: "docs",
    kind: "step",
    words: /\bdocs?\b|documentation|\bdocument(e|er)?\b|readme/,
    data: step(
      "Update the docs",
      "Update the documentation that the change makes wrong."
    ),
    offer: "Update the docs",
  },
  {
    id: "pr",
    kind: "step",
    words: /pull request|merge request|\bprs?\b/,
    data: step(
      "Open the pull request",
      "Commit, push and open a pull request that explains the change."
    ),
    offer: "Open a pull request",
  },
  {
    id: "release",
    kind: "step",
    words: /deplo|releas|publish|publie|mise en prod/,
    data: step("Release it", "Publish the new version."),
  },
]

const textOf = ({ data }: FlowNode) =>
  plain([data.name, ...(data.checks ?? []).map((c) => c.run)].join(" "))
const isA = (n: FlowNode, p: Part) =>
  (n.data.kind === p.kind || (p.id === "pr" && n.data.kind === "end")) &&
  p.words.test(textOf(n))
const rank = (n: FlowNode) =>
  n.data.kind === "end"
    ? parts.length
    : parts.findIndex((p) => n.data.kind === p.kind && isA(n, p))

/** A new workflow nobody has worked on yet. */
export const isBlank = ({ nodes }: Pick<Workflow, "nodes">) =>
  nodes.length <= 3 &&
  nodes.every(
    ({ data }) =>
      data.kind === "start" ||
      data.kind === "end" ||
      (data.kind === "step" && !data.prompt?.trim())
  )

export const suggestions = (w: Pick<Workflow, "nodes">) =>
  isBlank(w)
    ? [
        "Build a feature, run the tests, make sure the tests are good, then open a pull request",
        "Reproduce a bug, fix it, run the tests, then review the change",
        "Write a plan, wait for my approval, then build the feature and run lint",
      ]
    : parts
        .filter((p) => p.offer && !w.nodes.some((n) => isA(n, p)))
        .map((p) => p.offer!)
        .slice(0, 3)

const next = (g: Graph, n: FlowNode) =>
  g.edges.find(
    (e) => e.source === n.id && e.sourceHandle === outputs(n.data)[0]?.id
  )?.target

/** The steps gone through when everything goes well. */
function mainPath(g: Graph) {
  const path: FlowNode[] = []
  let at = g.nodes.find((n) => n.data.kind === "start")
  while (at && !path.includes(at)) {
    path.push(at)
    const id = next(g, at)
    at = g.nodes.find((n) => n.id === id)
  }
  return path
}

/** Puts a step in the place of another one, which moves down with all that follows. */
function put(
  g: Graph,
  node: FlowNode,
  target: FlowNode,
  /** links to redirect to the new step */
  links: string[]
): Graph {
  const above = g.edges.filter((e) => links.includes(e.id))
  let edges = above.reduce(
    (all, e) => connect(all, e.source, e.sourceHandle!, node.id),
    g.edges
  )
  edges = connect(edges, node.id, outputs(node.data)[0].id, target.id)
  const position = {
    x: target.position.x + (nodeWidth(target.data) - nodeWidth(node.data)) / 2,
    y: target.position.y,
  }
  const room = makeRoom(g, position.y, nodeHeight(node.data) + 96)
  return settle({
    edges,
    nodes: [...room.nodes, { ...node, position }],
    groups: room.groups?.map((x) =>
      x.nodes.includes(target.id) &&
      above.some((e) => x.nodes.includes(e.source))
        ? { ...x, nodes: [...x.nodes, node.id] }
        : x
    ),
  })
}

function before(g: Graph, node: FlowNode, target: FlowNode) {
  const back = loops(g.nodes, g.edges)
  return put(
    g,
    node,
    target,
    g.edges
      .filter((e) => e.target === target.id && !back.has(e.id))
      .map((e) => e.id)
  )
}

function after(g: Graph, node: FlowNode, source: FlowNode) {
  const main = g.edges.find(
    (e) =>
      e.source === source.id && e.sourceHandle === outputs(source.data)[0]?.id
  )
  const target = g.nodes.find((n) => n.id === main?.target)
  return main && target ? put(g, node, target, [main.id]) : undefined
}

/** Sends the outputs that lead nowhere back to the work to redo. */
function mend(g: Graph, ids: string[]): Graph {
  let edges = g.edges
  const path = mainPath(g)
  for (const node of g.nodes.filter((n) => ids.includes(n.id))) {
    const behind = path
      .slice(0, Math.max(0, path.indexOf(node)))
      .filter((n) => n.data.kind === "step")
    const wanted = isA(
      node,
      parts.find((p) => p.id === "good-tests")!
    )
      ? ["write-tests", "build", "fix"]
      : node.data.kind === "check"
        ? ["build", "fix"]
        : []
    const target =
      wanted
        .map((id) =>
          behind.findLast((n) =>
            isA(
              n,
              parts.find((p) => p.id === id)!
            )
          )
        )
        .find(Boolean) ?? behind.at(-1)
    for (const out of outputs(node.data).slice(1))
      if (
        target &&
        !edges.some((e) => e.source === node.id && e.sourceHandle === out.id)
      )
        edges = connect(edges, node.id, out.id, target.id)
  }
  return { ...g, edges }
}

const small = new Set(
  "the and for step steps etape etapes les des une que qui this that cette sur avec".split(
    " "
  )
)
const tokens = (text: string) =>
  (plain(text).match(/[\p{L}\d]{3,}/gu) ?? []).filter((t) => !small.has(t))

/** The step the user talks about, by its name or by what it does. */
function find(g: Graph, said: string, selected?: string) {
  if (selected && /^\s*(it|this|that|ca|cette|celle-ci|l')\b/.test(said))
    return g.nodes.find((n) => n.id === selected)
  if (/^\s*(the |la )?(end|fin)\b/.test(said))
    return g.nodes.find((n) => n.data.kind === "end")
  const words = tokens(said)
  const best = g.nodes
    .map((n) => ({
      n,
      hits: tokens(n.data.name).filter((t) => words.includes(t)).length,
    }))
    .sort((a, b) => b.hits - a.hits)[0]
  if (best?.hits) return best.n
  const wanted = parts.filter((p) => p.words.test(said))
  return g.nodes.find((n) => wanted.some((p) => isA(n, p)))
}

const capital = (text: string) => text[0].toUpperCase() + text.slice(1)

export type Result = { reply: string; changes: Change[]; graph?: Graph }

/** Applies a request to a workflow. What the user did by hand stays as it is. */
export function improve(
  workflow: Graph,
  message: string,
  selected?: string
): Result {
  const text = message.normalize("NFC")
  const all = plain(text)
  const start = workflow.nodes.find((n) => n.data.kind === "start")!
  const over = /start over|from scratch|recommence|repar\w* de zero/.test(all)
  const fresh = over || isBlank(workflow)
  let g: Graph = { ...workflow }
  if (fresh) {
    const end =
      workflow.nodes.find((n) => n.data.kind === "end") ??
      makeNode("end", { x: 0, y: 0 })
    g = {
      nodes: [start, end],
      edges: connect([], start.id, outputs(start.data)[0].id, end.id),
      groups: [],
    }
  }
  const here = fresh ? undefined : selected
  const changes: Change[] = []
  const ignored: string[] = []
  const notes: string[] = []
  const note = (kind: Change["kind"], n: FlowNode, name = n.data.name) => {
    if (!changes.some((c) => c.id === n.id && c.kind !== "removed"))
      changes.push({ kind, id: n.id, name })
  }
  const update = (n: FlowNode, data: Partial<NodeData>) => {
    g = settle({
      ...g,
      nodes: g.nodes.map((x) =>
        x.id === n.id ? { ...x, data: { ...x.data, ...data } } : x
      ),
    })
    note("changed", n, data.name)
  }
  const insert = (node: FlowNode, at?: { where: string; n: FlowNode }) => {
    const chosen = g.nodes.find((n) => n.id === here)
    const mine = rank(node)
    const placed =
      at?.where === "after"
        ? after(g, node, at.n)
        : at
          ? before(g, node, at.n)
          : chosen
            ? after(g, node, chosen)
            : undefined
    const later = mainPath(g).find(
      (n) => rank(n) > (mine < 0 ? parts.length - 1 : mine)
    )
    const result = placed ?? (later && before(g, node, later))
    if (!result) {
      notes.push(
        `I could not place "${node.data.name}": nothing leads to an end.`
      )
      return
    }
    g = mend(result, [node.id])
    note("added", node)
  }

  const clause = /[,;\n]|\.(?=\s|$)|\b(?:and|then|et|puis|ensuite)\b/g
  let from = 0
  const clauses: { said: string; raw: string }[] = []
  for (const m of [...all.matchAll(clause), { index: all.length, 0: "" }]) {
    clauses.push({
      said: all.slice(from, m.index),
      raw: text.slice(from, m.index),
    })
    from = m.index + m[0].length
  }

  for (const { said, raw } of clauses) {
    if (!said.trim()) continue
    const command = raw.match(/`([^`]+)`/)?.[1]
    const tries = said.match(
      /(\d+) *(times|attempts|tries|essais|fois|tentativ)/
    )
    const rename =
      /(?:rename|renomme\w*)\s+(.+?)\s+(?:to|as|into|en|par)\s+(.+)/d.exec(said)
    const remove =
      /\b(?:remove|delete|drop|without|enleve\w*|supprim\w*|retire\w*|sans)\b\s*(.+)/.exec(
        said
      )
    if (rename) {
      const n = find(g, rename[1], here)
      const name = raw.slice(...rename.indices![2]!).trim()
      if (n) update(n, { name: name.replace(/^["“«\s]+|["”»\s]+$/g, "") })
      else ignored.push(raw)
      continue
    }
    if (remove && !fresh) {
      const n = find(g, remove[1], here)
      if (!n || n.data.kind === "start") ignored.push(raw)
      else if (n.data.kind === "end")
        notes.push("I kept the end: a workflow needs one.")
      else if (
        new Set(
          g.edges
            .filter(
              (e) => e.source === n.id && !loops(g.nodes, g.edges).has(e.id)
            )
            .map((e) => e.target)
        ).size > 1
      )
        notes.push(
          `I kept "${n.data.name}": several paths start there, so choose yourself which one stays.`
        )
      else {
        const back = loops(g.nodes, g.edges)
        const target = next(g, n)
        const hanging = g.edges
          .filter((e) => e.target === n.id && back.has(e.id))
          .map((e) => e.source)
        let { edges } = g
        for (const e of edges)
          if (e.target === n.id && !back.has(e.id) && target)
            edges = connect(edges, e.source, e.sourceHandle!, target)
        g = mend(
          settle({
            ...g,
            nodes: g.nodes.filter((x) => x.id !== n.id),
            edges: edges.filter((e) => e.source !== n.id && e.target !== n.id),
          }),
          hanging
        )
        changes.push({ kind: "removed", id: n.id, name: n.data.name })
      }
      continue
    }

    const place = /\b(before|after|avant|apres)\b\s*(?:de |d'|que )?(.+)/.exec(
      said
    )
    const n = place && find(g, place[2], here)
    const at = n
      ? {
          where: /after|apres/.test(place[1]) ? "after" : "before",
          n,
        }
      : undefined
    const wish = at ? said.slice(0, place!.index) : said
    const wanted = parts.filter((p) => p.words.test(wish))
    const missing = wanted.filter(
      (p) =>
        (p.id === "approval" && (at || here)) || !g.nodes.some((x) => isA(x, p))
    )
    for (const p of missing)
      insert(
        makeNode(
          p.kind,
          { x: 0, y: 0 },
          {
            ...structuredClone(p.data),
            ...(p.kind === "check" &&
              command && { checks: [makeCheck(command)] }),
          }
        ),
        at
      )
    const custom =
      /\b(?:add|insert|ajout\w*|insere\w*)\s+(?:an? |une? )?(?:new |nouvelle )?(?:step|etape|node|n(?:oe|œ)ud)\s*(?:to |that |which |for |pour |qui |de |d')?(.+)/d.exec(
        wish
      )
    const check = g.nodes.find(
      (x) =>
        x.data.kind === "check" &&
        (here ? x.id === here : !wanted.length || wanted.some((p) => isA(x, p)))
    )
    if (custom && !wanted.length) {
      const name = capital(raw.slice(...custom.indices![1]!).trim())
      insert(makeNode("step", { x: 0, y: 0 }, step(name, `${name}.`)), at)
    } else if (check && tries)
      update(check, { max: Math.min(Math.max(Number(tries[1]), 1), 20) })
    else if (check && command && !missing.length)
      update(check, { checks: [makeCheck(command)] })
    else if (!wanted.length) ignored.push(raw)
    else if (!missing.length)
      notes.push(
        `"${g.nodes.find((x) => isA(x, wanted[0]))!.data.name}" already does that.`
      )
  }

  const about = workflow.nodes.find((n) => n.id === here)
  if (!changes.length && !notes.length && about?.data.kind === "step") {
    const prompt = [about.data.prompt?.trim(), text.trim()]
      .filter(Boolean)
      .join("\n")
    update(about, { prompt })
    return {
      graph: g,
      changes,
      reply: `Added to the instructions of "${about.data.name}".`,
    }
  }
  if (!changes.length)
    return {
      changes,
      reply:
        notes.join(" ") ||
        "I did not understand what to change. Name a step to add, move before another, rename or remove, or say how you like to work.",
    }

  if (fresh) {
    // Tests and checks need something to test.
    const has = (id: string) =>
      g.nodes.some((n) =>
        isA(
          n,
          parts.find((p) => p.id === id)!
        )
      )
    if (
      !has("build") &&
      !has("fix") &&
      ["write-tests", "run-tests", "good-tests", "lint", "plan"].some(has)
    )
      insert(
        makeNode(
          "step",
          { x: 0, y: 0 },
          structuredClone(parts.find((p) => p.id === "build")!.data)
        )
      )
    // The work to go back to may have been added after the checks.
    const checks = g.nodes.filter((n) => outputs(n.data).length > 1)
    g = mend(
      {
        ...g,
        edges: g.edges.filter(
          (e) =>
            !checks.some(
              (n) =>
                n.id === e.source && e.sourceHandle !== outputs(n.data)[0].id
            )
        ),
      },
      checks.map((n) => n.id)
    )
    g = tidy(g)
    const order = mainPath(g).map((n) => n.id)
    changes.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    const loop = checks.length
      ? " When something is not good enough, Claude goes back to the work instead of moving on."
      : ""
    return {
      graph: g,
      changes,
      reply: `Here is a first version, in ${changes.length} ${changes.length > 1 ? "steps" : "step"}.${loop} Change anything on the canvas, or tell me what to improve.`,
    }
  }
  const left = ignored.filter((c) => tokens(c).length > 1).map((c) => c.trim())
  return {
    graph: g,
    changes,
    reply: [
      "Done, the rest is untouched.",
      ...notes,
      left.length &&
        `I did not understand: ${left.map((c) => `"${c}"`).join(", ")}.`,
    ]
      .filter(Boolean)
      .join(" "),
  }
}
