import { card, check, edit, expect, flow, paths, test } from "./claude.ts"

// Every test needs a session.
test.beforeEach(({ claude }) => expect(claude).toBeDefined())

const shop = flow("Shop", "start > a, a > end", {})
/** The workflow, with something else done by A. */
const withA = (a: object) => flow("Shop", "start > a, a > end", { a: { ...a } })
const checked = (...commands: object[]) =>
  flow("Shop", "start > a, a.pass > end, a.fail > a", {
    a: { check: { commands: commands.map((c, i) => ({ id: `c${i}`, ...c })) } },
  })

for (const [scenario, workflow, problem] of [
  [
    "Unreachable step",
    { ...shop, links: shop.links.slice(1) },
    "Nothing leads here",
  ],
  [
    "Output without a link",
    flow("Shop", "start > a, a.pass > end", { a: check("npm test") }),
    '"Fails" leads nowhere',
  ],
  [
    "No instructions",
    withA({ claude: { instructions: "" } }),
    "Claude has no instructions",
  ],
  ["No command", checked(), "No command to run"],
  ["Empty command", checked({ run: "npm test" }, {}), "A command is empty"],
  [
    "Check that cannot fail",
    checked({ run: "npm test", mayFail: true }),
    "Every command may fail, so this check always passes",
  ],
  ["No workflow chosen", withA({ runWorkflow: {} }), "No workflow is chosen"],
  [
    "Workflow gone",
    withA({ runWorkflow: { workflowId: "GONE" } }),
    "The chosen workflow no longer exists",
  ],
  [
    "No file listed",
    withA({ claude: { instructions: "Do it.", files: "FILE_RULE_SOME" } }),
    "No file or folder is listed",
  ],
  [
    "Path without a condition",
    flow("Shop", "start > a, a.big > end, a.small > end", {
      a: {
        intersection: {
          paths: [
            { id: "big", name: "Big" },
            paths("small").intersection.paths[0],
          ],
        },
      },
    }),
    "A path has no condition, so Claude cannot choose it",
  ],
] as const)
  test(`workflow-steps: ${scenario}`, async ({ page, add, api }) => {
    await edit(page, { add, api }, workflow)
    await expect(
      card(page, "A").getByRole("img", { name: problem })
    ).toBeVisible()
    await expect(page.getByRole("button", { name: "Run it" })).toBeDisabled()
  })

test("a workflow deleted meanwhile keeps the step from running", async ({
  page,
  add,
  api,
}) => {
  const other = await add({ ...shop, name: "Other" })
  await edit(page, { add, api }, withA({ runWorkflow: { workflowId: other } }))
  const run = page.getByRole("button", { name: "Run it" })
  await expect(run).toBeEnabled()
  await api("WorkflowService/DeleteWorkflow", { id: other })
  await expect(card(page, "A")).toContainText("No workflow chosen")
  await expect(run).toBeDisabled()
})

test("workflow-steps: Endless workflows", async ({ page, add, api }) => {
  const { id } = await edit(page, { add, api }, withA({ runWorkflow: {} }))
  const back = await add(withA({ runWorkflow: { workflowId: id } }))
  await api("WorkflowService/EditWorkflow", {
    id,
    edit: {
      setStep: { id: "a", name: "A", runWorkflow: { workflowId: back } },
    },
  })
  await expect(
    card(page, "A").getByRole("img", {
      name: "This would start the same workflows forever",
    })
  ).toBeVisible()
})

test("workflow-steps: Run refused", async ({ page, add, api }) => {
  const { id, now } = await edit(
    page,
    { add, api },
    withA({ claude: { instructions: "" } })
  )
  await page.getByLabel("Workflow name").fill("Unfinished")
  await expect.poll(async () => (await now()).name).toBe("Unfinished")
  await expect(page.getByRole("button", { name: "Run it" })).toBeDisabled()
  const refused = await page.request.post(
    new URL("/factory.v1.RunService/StartRun", page.url()).href,
    { data: { workflow: id, request: "Go" } }
  )
  expect(refused.ok()).toBe(false)
})
