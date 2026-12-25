import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Copy,
  MoreHorizontal,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react"
import { useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PANEL, useStore } from "@/lib/store"
import {
  makeCheck,
  newId,
  type Branch,
  type Check,
  type FlowNode,
  type Kind,
  type NodeData,
  type Problem,
} from "@/lib/workflow"
import { Resizer } from "./resizer"
import { Add, Choice, Entry, Group, Item, Lines, Text, Toggle } from "./fields"
import { kinds } from "./flow/kinds"

type Props = {
  data: NodeData
  /** Name of the step each output leads to. */
  leads: Record<string, string | undefined>
  /** Typing: undo goes back to when the field was entered. */
  change: (d: Partial<NodeData>) => void
  /** Choosing, adding, removing: one undo step each. */
  pick: (d: Partial<NodeData>) => void
}

function move<T>(list: T[], from: number, by: number) {
  const next = [...list]
  next.splice(from + by, 0, ...next.splice(from, 1))
  return next
}
const toggled = <T,>(list: T[], item: T, on: boolean) =>
  on ? [...list, item] : list.filter((x) => x !== item)

/** Order and removal, shared by the paths and the commands. */
function ItemActions({
  name,
  index,
  count,
  min,
  onMove,
  onRemove,
}: {
  name: string
  index: number
  count: number
  min: number
  onMove: (by: number) => void
  onRemove: () => void
}) {
  return (
    <div className="flex items-center gap-1 p-1.5">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Move ${name} up`}
        disabled={index === 0}
        onClick={() => onMove(-1)}
      >
        <ArrowUp />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Move ${name} down`}
        disabled={index === count - 1}
        onClick={() => onMove(1)}
      >
        <ArrowDown />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="ml-auto text-muted-foreground hover:text-destructive"
        disabled={count <= min}
        onClick={onRemove}
      >
        <Trash2 />
        Remove
      </Button>
    </div>
  )
}

const Work = ({ data, change, pick }: Props) => (
  <>
    <Group title="Instructions">
      <Text
        label="Instructions"
        className="min-h-28"
        value={data.prompt}
        placeholder="Describe the work, as you would to a colleague"
        onChange={(e) => change({ prompt: e.target.value })}
      />
    </Group>
    <Group
      title="File for you to read"
      hint="Claude writes it during this step and puts it forward for you."
    >
      <Entry
        label="File"
        className="w-52"
        value={data.document ?? ""}
        placeholder="specs/checkout.md"
        onChange={(e) =>
          change({ document: e.target.value.trim() || undefined })
        }
      />
    </Group>
    <Lines
      title="Done when"
      add="Add a condition"
      placeholder="Every new rule has a test"
      hint="Claude checks these before it moves on."
      values={data.doneWhen}
      onChange={(doneWhen) => change({ doneWhen })}
      onStep={(doneWhen) => pick({ doneWhen })}
    />
    <Group>
      <Toggle
        label="May ask me questions"
        hint={
          data.questions
            ? undefined
            : "It decides alone and says what it assumed."
        }
        checked={!!data.questions}
        onChange={(questions) => pick({ questions })}
      />
    </Group>
  </>
)

const Permissions = ({ data, change, pick }: Props) => (
  <>
    <Group>
      <Choice
        label="Commands"
        value={data.commands ?? "ask"}
        options={[
          ["ask", "Ask me each time"],
          ["allow", "Run without asking"],
          ["never", "Never run any"],
        ]}
        onChange={(commands) => pick({ commands })}
      />
      <Choice
        label="Files"
        value={data.files ?? "all"}
        options={[
          ["all", "Change any file"],
          ["some", "Change some files"],
          ["none", "Read only"],
        ]}
        onChange={(files) => pick({ files })}
      />
    </Group>
    {(data.commands ?? "ask") === "ask" && (
      <Lines
        title="Commands always allowed"
        add="Add a command"
        placeholder="npm test"
        mono
        values={data.allowed}
        onChange={(allowed) => change({ allowed })}
        onStep={(allowed) => pick({ allowed })}
      />
    )}
    {data.files === "some" && (
      <Lines
        title="Files it may change"
        add="Add a file or folder"
        placeholder="src/checkout/**"
        mono
        values={data.paths}
        onChange={(paths) => change({ paths })}
        onStep={(paths) => pick({ paths })}
      />
    )}
  </>
)

const Claude = ({ data, change, pick }: Props) => (
  <>
    <Group
      hint={
        data.context === "fresh"
          ? "Suits a review: Claude judges the work without the reasons that led to it."
          : undefined
      }
    >
      <Choice
        label="Model"
        value={data.model ?? "session"}
        options={[
          ["session", "Same as session"],
          ["opus", "Opus"],
          ["sonnet", "Sonnet"],
          ["haiku", "Haiku"],
        ]}
        onChange={(model) => pick({ model })}
      />
      <Choice
        label="Effort"
        value={data.effort ?? "session"}
        options={[
          ["session", "Same as session"],
          ["low", "Low"],
          ["medium", "Medium"],
          ["high", "High"],
        ]}
        onChange={(effort) => pick({ effort })}
      />
      <Choice
        label="Memory"
        value={data.context ?? "same"}
        options={[
          ["same", "Whole conversation"],
          ["fresh", "Last result only"],
        ]}
        onChange={(context) => pick({ context })}
      />
    </Group>
    <Lines
      title="Skills"
      add="Add a skill"
      placeholder="tdd"
      mono
      values={data.skills}
      onChange={(skills) => change({ skills })}
      onStep={(skills) => pick({ skills })}
    />
  </>
)

function Paths({ data, leads, change, pick }: Props) {
  const [open, setOpen] = useState<string>()
  const branches = data.branches ?? []
  const set = (id: string, d: Partial<Branch>) =>
    change({
      branches: branches.map((b) => (b.id === id ? { ...b, ...d } : b)),
    })
  const add = () => {
    const id = newId()
    pick({
      branches: [
        ...branches,
        { id, label: `Path ${branches.length + 1}`, when: "" },
      ],
    })
    setOpen(id)
  }
  return (
    <Group hint="Claude compares the request with each condition.">
      {branches.map((b, i) => (
        <Item
          key={b.id}
          title={b.label || "Unnamed path"}
          detail={b.when || "No condition yet"}
          open={open === b.id}
          onToggle={() => setOpen(open === b.id ? undefined : b.id)}
          aside={
            leads[b.id] ? (
              <span className="flex max-w-[40%] shrink-0 items-center gap-1 text-xs text-muted-foreground">
                <ArrowRight className="size-3.5 shrink-0" />
                <span className="truncate">{leads[b.id]}</span>
              </span>
            ) : (
              <span className="flex shrink-0 items-center gap-1 text-xs text-you">
                <TriangleAlert className="size-3.5" />
                Not linked
              </span>
            )
          }
        >
          <Entry
            label="Name"
            className="w-44"
            value={b.label}
            onChange={(e) => set(b.id, { label: e.target.value })}
          />
          <Text
            label={`Condition of path ${b.label}`}
            className="min-h-16"
            value={b.when}
            placeholder="Take this path when..."
            onChange={(e) => set(b.id, { when: e.target.value })}
          />
          <ItemActions
            name={b.label}
            index={i}
            count={branches.length}
            min={2}
            onMove={(by) => pick({ branches: move(branches, i, by) })}
            onRemove={() =>
              pick({
                branches: branches.filter((x) => x.id !== b.id),
                fallback: data.fallback === b.id ? undefined : data.fallback,
              })
            }
          />
        </Item>
      ))}
      <Add onClick={add}>Add a path</Add>
    </Group>
  )
}

function Judgement({ data, change, pick }: Props) {
  const looksAt = data.looksAt ?? ["request"]
  return (
    <>
      <Group>
        <Choice
          label="When unsure"
          value={data.doubt ?? "ask"}
          options={[
            ["ask", "Ask me to choose"],
            ["never", "Pick the closest"],
            ["always", "Always ask me"],
          ]}
          onChange={(doubt) => pick({ doubt })}
        />
        {data.doubt !== "always" && (
          <>
            <Choice
              label="Sure when"
              value={data.certainty ?? "normal"}
              options={[
                ["normal", "One path fits better"],
                ["strict", "Several clues agree"],
              ]}
              onChange={(certainty) => pick({ certainty })}
            />
            <Choice
              label="If nothing fits"
              value={data.fallback ?? "none"}
              options={[
                ["none", "Treat as unsure"],
                ...(data.branches ?? []).map((b): [string, string] => [
                  b.id,
                  b.label || "Unnamed path",
                ]),
              ]}
              onChange={(v) => pick({ fallback: v === "none" ? undefined : v })}
            />
          </>
        )}
      </Group>
      <Group title="Claude looks at">
        {(
          [
            ["request", "The request"],
            ["previous", "Results of previous steps"],
            ["files", "Files changed so far"],
          ] as const
        ).map(([key, text]) => (
          <Toggle
            key={key}
            label={text}
            checked={looksAt.includes(key)}
            onChange={(on) => pick({ looksAt: toggled(looksAt, key, on) })}
          />
        ))}
      </Group>
      <Group title="Advice">
        <Text
          label="Advice"
          className="min-h-16"
          value={data.guidance ?? ""}
          placeholder="Between two sizes, take the larger one"
          onChange={(e) => change({ guidance: e.target.value })}
        />
      </Group>
    </>
  )
}

function Commands({ data, change, pick }: Props) {
  const checks = data.checks ?? []
  const [open, setOpen] = useState(
    checks.length === 1 ? checks[0].id : undefined
  )
  const set = (id: string, d: Partial<Check>) => ({
    checks: checks.map((c) => (c.id === id ? { ...c, ...d } : c)),
  })
  const add = () => {
    const check = makeCheck()
    pick({ checks: [...checks, check] })
    setOpen(check.id)
  }
  return (
    <>
      <Group>
        {checks.map((c, i) => (
          <Item
            key={c.id}
            title={c.name || `Command ${i + 1}`}
            detail={
              <span className="font-mono">{c.run || "Nothing to run yet"}</span>
            }
            open={open === c.id}
            onToggle={() => setOpen(open === c.id ? undefined : c.id)}
            aside={
              c.optional && (
                <span className="shrink-0 text-xs text-muted-foreground">
                  may fail
                </span>
              )
            }
          >
            <Text
              label={`Command ${i + 1}`}
              className="min-h-14 font-mono text-[13px]"
              value={c.run}
              placeholder="npm test"
              onChange={(e) => change(set(c.id, { run: e.target.value }))}
            />
            <Entry
              label="Name"
              className="w-44"
              value={c.name}
              placeholder={`Command ${i + 1}`}
              onChange={(e) => change(set(c.id, { name: e.target.value }))}
            />
            <Entry
              label="Folder"
              className="w-44 font-mono text-[13px]"
              value={c.folder ?? ""}
              placeholder="Project root"
              onChange={(e) => change(set(c.id, { folder: e.target.value }))}
            />
            <Entry
              label="Minutes at most"
              type="number"
              min={1}
              className="w-24"
              value={c.minutes ?? ""}
              placeholder="No limit"
              onChange={(e) =>
                change(
                  set(c.id, {
                    minutes:
                      e.target.valueAsNumber > 0
                        ? e.target.valueAsNumber
                        : undefined,
                  })
                )
              }
            />
            <Toggle
              label="May fail"
              hint={
                c.optional
                  ? "A failure is reported, the check still passes."
                  : undefined
              }
              checked={!!c.optional}
              onChange={(optional) => pick(set(c.id, { optional }))}
            />
            <ItemActions
              name={c.name || `command ${i + 1}`}
              index={i}
              count={checks.length}
              min={1}
              onMove={(by) => pick({ checks: move(checks, i, by) })}
              onRemove={() =>
                pick({ checks: checks.filter((x) => x.id !== c.id) })
              }
            />
          </Item>
        ))}
        <Add onClick={add}>Add a command</Add>
      </Group>
      {checks.length > 1 && (
        <Group>
          <Choice
            label="Run"
            value={data.order ?? "stop"}
            options={[
              ["stop", "Stop at first failure"],
              ["all", "One after another"],
              ["together", "All at once"],
            ]}
            onChange={(order) => pick({ order })}
          />
        </Group>
      )}
    </>
  )
}

const Failure = ({ data, change, pick }: Props) => (
  <Group>
    <Entry
      label="Attempts"
      type="number"
      min={1}
      max={9}
      className="w-20"
      value={data.max ?? 3}
      onChange={(e) =>
        change({ max: Math.min(9, Math.max(1, e.target.valueAsNumber || 1)) })
      }
    />
    <Choice
      label="After the last one"
      value={data.giveUp ?? "ask"}
      options={[
        ["ask", "Ask me what to do"],
        ["pass", "Go on anyway"],
      ]}
      onChange={(giveUp) => pick({ giveUp })}
    />
    <Choice
      label="Claude gets"
      value={data.output ?? "failures"}
      options={[
        ["failures", "Only what failed"],
        ["full", "The full output"],
      ]}
      onChange={(output) => pick({ output })}
    />
  </Group>
)

function Display({ data, change, pick }: Props) {
  const shows = data.shows ?? []
  return (
    <>
      <Group title="Message">
        <Text
          label="Message"
          className="min-h-16"
          value={data.message ?? ""}
          placeholder="Read the plan before any code is written"
          onChange={(e) => change({ message: e.target.value })}
        />
      </Group>
      <Group title="Shown to you">
        {(
          [
            ["summary", "Summary of the work"],
            ["files", "Changed files"],
            ["preview", "Link to a preview"],
          ] as const
        ).map(([key, text]) => (
          <Toggle
            key={key}
            label={text}
            checked={shows.includes(key)}
            onChange={(on) => pick({ shows: toggled(shows, key, on) })}
          />
        ))}
      </Group>
    </>
  )
}

const Answer = ({ data, change, pick }: Props) => (
  <>
    <Lines
      title="Tick before approving"
      add="Add a point"
      placeholder="I tried it on a phone"
      values={data.checklist}
      onChange={(checklist) => change({ checklist })}
      onStep={(checklist) => pick({ checklist })}
    />
    <Group>
      <Toggle
        label="Explain requested changes"
        hint="The work cannot go back without a reason."
        checked={!!data.needReason}
        onChange={(needReason) => pick({ needReason })}
      />
    </Group>
  </>
)

const Request = ({ data, change, pick }: Props) => (
  <Lines
    title="Worth mentioning"
    add="Add a point"
    placeholder="who it is for"
    hint="Shown under the box where you type the request."
    values={data.expects}
    onChange={(expects) => change({ expects })}
    onStep={(expects) => pick({ expects })}
  />
)

const Result = ({ data, change }: Props) => (
  <Group title="Final report">
    <Text
      label="Final report"
      className="min-h-24"
      value={data.report ?? ""}
      placeholder="What changed, how to try it, and what is left to do"
      onChange={(e) => change({ report: e.target.value })}
    />
  </Group>
)

const Note = ({ data, change }: Props) => (
  <Group hint="For the people who read this workflow. Claude does not see it.">
    <Text
      label="Note"
      className="min-h-28"
      value={data.note ?? ""}
      placeholder="Why this step exists"
      onChange={(e) => change({ note: e.target.value })}
    />
  </Group>
)

function Start({ data, change, pick }: Props) {
  const { page, workflows, go } = useStore()
  const others = workflows.filter(
    (w) => page.name === "edit" && w.id !== page.id
  )
  const target = others.find((w) => w.id === data.workflow)
  return (
    <>
      <Group>
        <Choice
          label="Workflow"
          value={target?.id}
          options={others.map((w): [string, string] => [
            w.id,
            w.name || "Untitled",
          ])}
          onChange={(workflow) => pick({ workflow })}
        />
        {target && (
          <button
            onClick={() => go({ name: "edit", id: target.id })}
            className="flex h-11 w-full cursor-pointer items-center gap-2 px-3 text-sm text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent"
          >
            Open {target.name}
            <ArrowRight className="ml-auto size-4" />
          </button>
        )}
      </Group>
      <Group
        title="Request"
        hint="Leave it empty to pass on the current request."
      >
        <Text
          label="Request"
          className="min-h-16"
          value={data.request ?? ""}
          placeholder="Fix the bugs found by the review"
          onChange={(e) => change({ request: e.target.value })}
        />
      </Group>
      <Group>
        <Toggle
          label="Wait for its result"
          hint={
            data.background
              ? "It runs on its own, this workflow goes on."
              : undefined
          }
          checked={!data.background}
          onChange={(wait) => pick({ background: !wait })}
        />
      </Group>
    </>
  )
}

const tabs: Record<Kind, [string, (props: Props) => ReactNode][]> = {
  start: [["Request", Request]],
  step: [
    ["Work", Work],
    ["Permissions", Permissions],
    ["Claude", Claude],
  ],
  decision: [
    ["Paths", Paths],
    ["Judgement", Judgement],
  ],
  check: [
    ["Commands", Commands],
    ["On failure", Failure],
  ],
  approval: [
    ["Display", Display],
    ["Answer", Answer],
  ],
  workflow: [["Start", Start]],
  end: [["Result", Result]],
}

export function Inspector({
  node,
  leads,
  trouble,
}: {
  node: FlowNode
  leads: Props["leads"]
  trouble: Problem[]
}) {
  const { patchNode, record, removeNodes, duplicate, setGraph, resize } =
    useStore.getState()
  const width = useStore((s) => s.panel)
  const { data, id } = node
  const { icon: Icon, label, tint } = kinds[data.kind]
  const change = (d: Partial<NodeData>) => patchNode(id, d)
  const pick = (d: Partial<NodeData>) => {
    record()
    change(d)
  }
  const views = [...tabs[data.kind], ["Note", Note] as const]
  const close = () =>
    setGraph(({ nodes }) => ({
      nodes: nodes.map((n) => ({ ...n, selected: false })),
    }))

  return (
    <aside
      style={{ width }}
      className="relative z-20 flex max-w-[calc(100vw-3rem)] shrink-0 flex-col border-l bg-background max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:shadow-2xl"
      aria-label={`Settings of ${data.name}`}
      onFocus={(e) => e.target.matches("input,textarea") && record()}
    >
      <Resizer
        label="Width of the settings"
        edge="left"
        value={width}
        min={280}
        onResize={resize}
        onReset={() => resize(PANEL)}
      />
      <Tabs
        defaultValue={views[0][0]}
        className="min-h-0 flex-1 animate-in gap-0 duration-300 ease-out fade-in slide-in-from-right-3"
      >
        <header className="flex items-center gap-3 px-4 pt-4 pb-3">
          <span
            className={`grid size-10 shrink-0 place-items-center rounded-xl ${tint}`}
          >
            <Icon className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <input
              aria-label={
                data.kind === "decision" ? "Question to settle" : "Name"
              }
              value={data.name}
              placeholder="Untitled"
              onChange={(e) => change({ name: e.target.value })}
              className="-ml-1.5 w-full truncate rounded-md bg-transparent px-1.5 text-base leading-6 font-semibold outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            />
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
          <div className="flex self-start">
            {data.kind !== "start" && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Step actions"
                  >
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => duplicate([id])}>
                    <Copy />
                    Duplicate
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => removeNodes([id])}
                  >
                    <Trash2 />
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Close settings"
              onClick={close}
            >
              <X />
            </Button>
          </div>
        </header>
        <TabsList
          variant="line"
          className="w-full shrink-0 justify-start gap-4 border-b px-4 group-data-horizontal/tabs:h-10"
        >
          {views.map(([title]) => (
            <TabsTrigger
              key={title}
              value={title}
              className="h-full flex-none px-0 group-data-horizontal/tabs:after:bottom-[-4px]"
            >
              {title}
            </TabsTrigger>
          ))}
        </TabsList>
        <div className="flex-1 [scrollbar-width:thin] overflow-y-auto">
          {trouble.length > 0 && (
            <ul className="mx-4 mt-4 space-y-1.5 rounded-xl bg-you/10 px-3 py-2.5 text-sm">
              {trouble.map((t) => (
                <li key={t.text} className="flex gap-2">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0 text-you" />
                  {t.text}
                </li>
              ))}
            </ul>
          )}
          {views.map(([title, View]) => (
            <TabsContent
              key={title}
              value={title}
              className="animate-in space-y-6 p-4 duration-200 fade-in"
            >
              <View data={data} leads={leads} change={change} pick={pick} />
            </TabsContent>
          ))}
        </div>
      </Tabs>
    </aside>
  )
}
