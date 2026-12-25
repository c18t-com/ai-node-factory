type Spec = { capability: string; text: string }
type Test = { title: string; passed: boolean }
type Input = {
  /** what the product does today: everything there needs a test */
  specs: Spec[]
  /** what is being built: only ticked tasks need their tests */
  changes: { specs: Spec[]; tasks: string }[]
  tests: Test[]
}

/** Test titles by requirement, both written `<capability>: <name>`. */
function scenarios(specs: Spec[]) {
  const found = new Map<string, string[]>()
  for (const { capability, text } of specs) {
    let current: string[] = []
    for (const line of text.split("\n")) {
      const requirement = /^### Requirement: (.+)/.exec(line)?.[1].trim()
      const scenario = /^#### Scenario: (.+)/.exec(line)?.[1].trim()
      if (requirement)
        found.set(`${capability}: ${requirement}`, (current = []))
      if (scenario) current.push(`${capability}: ${scenario}`)
    }
  }
  return found
}

/** Requirements listed under each task, with whether the task is ticked. */
function covered(tasks: string) {
  const found = new Map<string, boolean>()
  let ticked = false
  for (const line of tasks.split("\n")) {
    const box = /^- \[(.*?)\]/.exec(line)
    if (box) ticked = box[1].trim().toLowerCase() === "x"
    const list = /^ {2}- `([a-z-]+)`: (.+)/.exec(line)
    for (const name of list?.[2].split("; ") ?? [])
      found.set(`${list![1]}: ${name.trim()}`, ticked)
  }
  return found
}

export function check({ specs, changes, tests }: Input): string[] {
  const errors: string[] = []
  const known = new Set<string>()
  const needed = new Set<string>()
  for (const list of scenarios(specs).values())
    for (const s of list) {
      known.add(s)
      needed.add(s)
    }
  for (const change of changes) {
    const wanted = scenarios(change.specs)
    const tasks = covered(change.tasks)
    for (const name of tasks.keys())
      if (!wanted.has(name))
        errors.push(`Unknown requirement in tasks: ${name}`)
    for (const [name, list] of wanted) {
      if (!tasks.has(name)) errors.push(`Requirement without a task: ${name}`)
      for (const s of list) {
        known.add(s)
        if (tasks.get(name)) needed.add(s)
      }
    }
  }
  const passed = new Set(tests.filter((t) => t.passed).map((t) => t.title))
  for (const s of needed)
    if (!passed.has(s)) errors.push(`Scenario without a passing test: ${s}`)
  for (const { title } of tests)
    if (/^[a-z]+(-[a-z]+)*: /.test(title) && !known.has(title))
      errors.push(`Test of an unknown scenario: ${title}`)
  return errors
}
