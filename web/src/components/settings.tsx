import { create } from "@bufbuild/protobuf"
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Copy,
  MoreHorizontal,
  SlidersHorizontal,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react"
import {
  createContext,
  useContext,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  ClaudeStepSchema,
  CommandRule,
  Doubt,
  Effort,
  FileRule,
  Model,
  Order,
  Shown,
  Source,
  type Approval,
  type Check,
  type ClaudeStep,
  type Command,
  type End,
  type Intersection,
  type Path,
  type RunWorkflow,
  type Start,
  type Step,
  type Workflow,
} from "@/gen/factory/v1/workflow_pb"
import { go } from "@/lib/address"
import { newGesture, type Editor } from "@/lib/editor"
import { useSession, useWidth } from "@/lib/session"
import { lookOf } from "@/lib/steps"
import { cn } from "@/lib/utils"
import {
  Add,
  Choice,
  Entry,
  Followed,
  Group,
  Item,
  Lines,
  Text,
  Toggle,
} from "./fields"
import { Resizer } from "./resizer"

type Props<T> = {
  value: T
  /** Typing: undo goes back to when the field was entered. */
  change: (d: Partial<T>) => void
  /** Choosing, adding, removing: undone one by one. */
  pick: (d: Partial<T>) => void
}

/** The step whose settings are open, and where it can lead. */
const Here = createContext<{
  step: Step
  workflow: Workflow
  link: (output: string, to: string) => void
} | null>(null)
const useHere = () => {
  const here = useContext(Here)
  if (!here) throw new Error("There is no step.")
  return here
}

function move<T>(list: T[], from: number, by: number) {
  const next = [...list]
  next.splice(from + by, 0, ...next.splice(from, 1))
  return next
}
const toggled = <T,>(list: T[], item: T, on: boolean) =>
  on ? [...list, item] : list.filter((x) => x !== item)
const without = <T,>(list: T[], index: number) =>
  list.filter((_, i) => i !== index)

const NOWHERE = ""

/** Links an output without the mouse. */
function LeadsTo({ output, label }: { output: string; label: string }) {
  const { step, workflow, link } = useHere()
  const to = workflow.links.find(
    (l) => l.from === step.id && l.output === output
  )?.to
  return (
    <Choice
      label={label}
      value={to ?? NOWHERE}
      options={[
        [NOWHERE, "Nowhere"],
        ...workflow.steps
          .filter((s) => s.id !== step.id && s.kind.case !== "start")
          .map((s): [string, string] => [s.id, s.name || "Untitled"]),
      ]}
      onChange={(id) => link(output, id)}
    />
  )
}

const Next = () => (
  <Group title="Leads to">
    <LeadsTo output="out" label="Next step" />
  </Group>
)

/** Order and removal, shared by the paths and the commands. */
function ItemActions({
  name,
  index,
  count,
  least,
  onMove,
  onRemove,
}: {
  name: string
  index: number
  count: number
  least: number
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
        disabled={count <= least}
        onClick={onRemove}
      >
        <Trash2 />
        Remove
      </Button>
    </div>
  )
}

const Work = ({ value, change, pick }: Props<ClaudeStep>) => (
  <>
    <Group title="Instructions">
      <Text
        label="Instructions"
        className="min-h-28"
        value={value.instructions}
        placeholder="Describe the work, as you would to a colleague"
        onChange={(e) => change({ instructions: e.target.value })}
      />
    </Group>
    <Group
      title="File for you to read"
      hint="Claude writes it during this step and puts it forward for you."
    >
      <Entry
        label="File"
        className="w-52"
        value={value.document}
        placeholder="specs/checkout.md"
        onChange={(e) => change({ document: e.target.value })}
      />
    </Group>
    <Lines
      title="Done when"
      add="Add a condition"
      placeholder="Every new rule has a test"
      hint="Claude checks these before it moves on."
      values={value.conditions}
      onChange={(conditions) => change({ conditions })}
      onStep={(conditions) => pick({ conditions })}
    />
    <Next />
  </>
)

const COMMANDS: [CommandRule, string][] = [
  [CommandRule.ASK, "Ask me each time"],
  [CommandRule.RUN, "Run without asking"],
  [CommandRule.REFUSE, "Never run any"],
]
const FILES: [FileRule, string][] = [
  [FileRule.ANY, "Change any file"],
  [FileRule.SOME, "Change some files"],
  [FileRule.NONE, "Read only"],
]
const QUESTIONS: [boolean, string][] = [
  [false, "May ask me"],
  [true, "Never asks"],
]
const MODELS: [Model, string][] = [
  [Model.SESSION, "Same as session"],
  [Model.OPUS, "Opus"],
  [Model.SONNET, "Sonnet"],
  [Model.HAIKU, "Haiku"],
]
const EFFORTS: [Effort, string][] = [
  [Effort.SESSION, "Same as session"],
  [Effort.LOW, "Low"],
  [Effort.MEDIUM, "Medium"],
  [Effort.HIGH, "High"],
]
const MEMORIES: [boolean, string][] = [
  [false, "Whole conversation"],
  [true, "Last result only"],
]

/** A setting of a step, or of the workflow itself. */
function Setting<T extends number | boolean>({
  value,
  workflow,
  options,
  ...props
}: Omit<ComponentProps<typeof Followed<T>>, "workflow"> & {
  /** Nothing for the settings of the workflow itself. */
  workflow?: { value: T | undefined }
}) {
  if (workflow)
    return (
      <Followed
        value={value}
        workflow={workflow.value}
        options={options}
        {...props}
      />
    )
  return (
    <Choice
      value={value === undefined || value === 0 ? options[0][0] : value}
      options={options}
      {...props}
    />
  )
}

type SettingsProps = Props<ClaudeStep> & {
  /** What the step follows, and what it uses in the end. Nothing for the settings of the workflow itself. */
  workflow?: ClaudeStep
  uses?: ClaudeStep
}

const Permissions = ({
  value,
  change,
  pick,
  workflow,
  uses = value,
}: SettingsProps) => (
  <>
    <Group
      title={workflow ? undefined : "Permissions"}
      hint={
        uses.noQuestions
          ? "Claude decides alone and says what it assumed."
          : undefined
      }
    >
      <Setting
        label="Commands"
        value={value.commands}
        workflow={workflow && { value: workflow.commands }}
        options={COMMANDS}
        onChange={(commands = CommandRule.UNSPECIFIED) => pick({ commands })}
      />
      <Setting
        label="Files"
        value={value.files}
        workflow={workflow && { value: workflow.files }}
        options={FILES}
        onChange={(files = FileRule.UNSPECIFIED) => pick({ files })}
      />
      <Setting
        label="Questions"
        value={value.noQuestions}
        workflow={workflow && { value: workflow.noQuestions }}
        options={QUESTIONS}
        onChange={(noQuestions) => pick({ noQuestions })}
      />
    </Group>
    {uses.commands === CommandRule.UNSPECIFIED && (
      <Lines
        title="Commands always allowed"
        add="Add a command"
        placeholder="npm test"
        mono
        values={value.allowedCommands}
        followed={workflow?.allowedCommands}
        onChange={(allowedCommands) => change({ allowedCommands })}
        onStep={(allowedCommands) => pick({ allowedCommands })}
      />
    )}
    {value.files === FileRule.SOME && (
      <Lines
        title="Files it may change"
        add="Add a file or folder"
        placeholder="src/checkout/**"
        mono
        values={value.paths}
        onChange={(paths) => change({ paths })}
        onStep={(paths) => pick({ paths })}
      />
    )}
  </>
)

const Claude = ({ value, pick, workflow, uses = value }: SettingsProps) => (
  <Group
    title={workflow ? undefined : "Claude"}
    hint={
      uses.freshMemory
        ? "Suits a review: Claude judges the work without the reasons that led to it."
        : undefined
    }
  >
    <Setting
      label="Model"
      value={value.model}
      workflow={workflow && { value: workflow.model }}
      options={MODELS}
      onChange={(model = Model.UNSPECIFIED) => pick({ model })}
    />
    <Setting
      label="Effort"
      value={value.effort}
      workflow={workflow && { value: workflow.effort }}
      options={EFFORTS}
      onChange={(effort = Effort.UNSPECIFIED) => pick({ effort })}
    />
    <Setting
      label="Memory"
      value={value.freshMemory}
      workflow={workflow && { value: workflow.freshMemory }}
      options={MEMORIES}
      onChange={(freshMemory) => pick({ freshMemory })}
    />
  </Group>
)

const Skills = ({ value, change, pick, workflow }: SettingsProps) => (
  <Lines
    title="Skills"
    add="Add a skill"
    placeholder="tdd"
    mono
    values={value.skills}
    followed={workflow?.skills}
    onChange={(skills) => change({ skills })}
    onStep={(skills) => pick({ skills })}
  />
)

function Paths({ value, change, pick }: Props<Intersection>) {
  const { step, workflow } = useHere()
  const [open, setOpen] = useState<string>()
  const { paths, fallback } = value
  const set = (id: string, d: Partial<Path>) =>
    change({ paths: paths.map((p) => (p.id === id ? { ...p, ...d } : p)) })
  return (
    <Group hint="Claude compares the request with each condition.">
      {paths.map((path, i) => {
        const link = workflow.links.find(
          (l) => l.from === step.id && l.output === path.id
        )
        const next = workflow.steps.find((s) => s.id === link?.to)
        return (
          <Item
            key={path.id}
            title={path.name || "Unnamed path"}
            detail={path.condition || "No condition yet"}
            open={open === path.id}
            onToggle={() => setOpen(open === path.id ? undefined : path.id)}
            aside={
              next ? (
                <span className="flex max-w-[40%] shrink-0 items-center gap-1 text-xs text-muted-foreground">
                  <ArrowRight className="size-3.5 shrink-0" />
                  <span className="truncate">{next.name || "Untitled"}</span>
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
              value={path.name}
              onChange={(e) => set(path.id, { name: e.target.value })}
            />
            <Text
              label={`Condition of path ${path.name}`}
              className="min-h-16"
              value={path.condition}
              placeholder="Take this path when..."
              onChange={(e) => set(path.id, { condition: e.target.value })}
            />
            <LeadsTo output={path.id} label="Leads to" />
            <ItemActions
              name={path.name}
              index={i}
              count={paths.length}
              least={2}
              onMove={(by) => pick({ paths: move(paths, i, by) })}
              onRemove={() =>
                pick({
                  paths: without(paths, i),
                  fallback: fallback === path.id ? "" : fallback,
                })
              }
            />
          </Item>
        )
      })}
      <Add
        onClick={() => {
          const id = crypto.randomUUID()
          const name = `Path ${paths.length + 1}`
          pick({ paths: [...paths, { id, name, condition: "" } as Path] })
          setOpen(id)
        }}
      >
        Add a path
      </Add>
    </Group>
  )
}

const Judgement = ({ value, change, pick }: Props<Intersection>) => (
  <>
    <Group>
      <Choice
        label="When unsure"
        value={value.doubt}
        options={[
          [Doubt.UNSPECIFIED, "Ask me to choose"],
          [Doubt.CLOSEST, "Pick the closest"],
          [Doubt.ALWAYS_ASK, "Always ask me"],
        ]}
        onChange={(doubt) => pick({ doubt })}
      />
      {value.doubt !== Doubt.ALWAYS_ASK && (
        <>
          <Choice
            label="Sure when"
            value={value.strict}
            options={[
              [false, "One path fits better"],
              [true, "Several clues agree"],
            ]}
            onChange={(strict) => pick({ strict })}
          />
          <Choice
            label="If nothing fits"
            value={value.fallback}
            options={[
              ["", "Treat as unsure"],
              ...value.paths.map((p): [string, string] => [
                p.id,
                p.name || "Unnamed path",
              ]),
            ]}
            onChange={(fallback) => pick({ fallback })}
          />
        </>
      )}
    </Group>
    <Group title="Claude looks at">
      {(
        [
          [Source.REQUEST, "The request"],
          [Source.PREVIOUS_RESULT, "Results of previous steps"],
          [Source.FILES, "Files changed so far"],
        ] as const
      ).map(([source, text]) => (
        <Toggle
          key={source}
          label={text}
          checked={value.looksAt.includes(source)}
          onChange={(on) =>
            pick({ looksAt: toggled(value.looksAt, source, on) })
          }
        />
      ))}
    </Group>
    <Group title="Advice">
      <Text
        label="Advice"
        className="min-h-16"
        value={value.advice}
        placeholder="Between two sizes, take the larger one"
        onChange={(e) => change({ advice: e.target.value })}
      />
    </Group>
  </>
)

function Commands({ value, change, pick }: Props<Check>) {
  const { commands } = value
  const [open, setOpen] = useState(
    commands.length === 1 ? commands[0].id : undefined
  )
  const set = (id: string, d: Partial<Command>) => ({
    commands: commands.map((c) => (c.id === id ? { ...c, ...d } : c)),
  })
  return (
    <>
      <Group>
        {commands.map((c, i) => (
          <Item
            key={c.id}
            title={c.name || `Command ${i + 1}`}
            detail={
              <span className="font-mono">{c.run || "Nothing to run yet"}</span>
            }
            open={open === c.id}
            onToggle={() => setOpen(open === c.id ? undefined : c.id)}
            aside={
              c.mayFail && (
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
              value={c.folder}
              placeholder="Project root"
              onChange={(e) => change(set(c.id, { folder: e.target.value }))}
            />
            <Entry
              label="Minutes at most"
              type="number"
              min={1}
              className="w-24"
              value={c.minutes || ""}
              placeholder="No limit"
              onChange={(e) =>
                change(set(c.id, { minutes: wholeNumber(e.target, 0, 9999) }))
              }
            />
            <Toggle
              label="May fail"
              hint={
                c.mayFail
                  ? "A failure is reported, the check still passes."
                  : undefined
              }
              checked={c.mayFail}
              onChange={(mayFail) => pick(set(c.id, { mayFail }))}
            />
            <ItemActions
              name={c.name || `command ${i + 1}`}
              index={i}
              count={commands.length}
              least={1}
              onMove={(by) => pick({ commands: move(commands, i, by) })}
              onRemove={() => pick({ commands: without(commands, i) })}
            />
          </Item>
        ))}
        <Add
          onClick={() => {
            const id = crypto.randomUUID()
            const added = { id, name: "", run: "", folder: "" } as Command
            pick({ commands: [...commands, added] })
            setOpen(id)
          }}
        >
          Add a command
        </Add>
      </Group>
      {commands.length > 1 && (
        <Group>
          <Choice
            label="Run"
            value={value.order}
            options={[
              [Order.UNSPECIFIED, "Stop at first failure"],
              [Order.ALL, "One after another"],
              [Order.TOGETHER, "All at once"],
            ]}
            onChange={(order) => pick({ order })}
          />
        </Group>
      )}
      <Group title="Leads to">
        <LeadsTo output="pass" label="Passes" />
        <LeadsTo output="fail" label="Fails" />
      </Group>
    </>
  )
}

const wholeNumber = (
  { valueAsNumber }: HTMLInputElement,
  least: number,
  most: number
) => Math.min(most, Math.max(least, Math.round(valueAsNumber || 0)))

const Failure = ({ value, change, pick }: Props<Check>) => (
  <Group>
    <Entry
      label="Attempts"
      type="number"
      min={1}
      max={9}
      className="w-20"
      value={value.attempts || 3}
      onChange={(e) => change({ attempts: wholeNumber(e.target, 1, 9) })}
    />
    <Choice
      label="After the last one"
      value={value.goOnAnyway}
      options={[
        [false, "Ask me what to do"],
        [true, "Go on anyway"],
      ]}
      onChange={(goOnAnyway) => pick({ goOnAnyway })}
    />
    <Choice
      label="Claude gets"
      value={value.fullOutput}
      options={[
        [false, "Only what failed"],
        [true, "The full output"],
      ]}
      onChange={(fullOutput) => pick({ fullOutput })}
    />
  </Group>
)

const Display = ({ value, change, pick }: Props<Approval>) => (
  <>
    <Group title="Message">
      <Text
        label="Message"
        className="min-h-16"
        value={value.message}
        placeholder="Read the plan before any code is written"
        onChange={(e) => change({ message: e.target.value })}
      />
    </Group>
    <Group title="Shown to you">
      {(
        [
          [Shown.SUMMARY, "Summary of the work"],
          [Shown.FILES, "Changed files"],
          [Shown.PREVIEW, "Link to a preview"],
        ] as const
      ).map(([shown, text]) => (
        <Toggle
          key={shown}
          label={text}
          checked={value.shows.includes(shown)}
          onChange={(on) => pick({ shows: toggled(value.shows, shown, on) })}
        />
      ))}
    </Group>
    <Group title="Leads to">
      <LeadsTo output="approved" label="Approved" />
      <LeadsTo output="changes" label="Changes requested" />
    </Group>
  </>
)

const Answer = ({ value, change, pick }: Props<Approval>) => (
  <>
    <Lines
      title="Tick before approving"
      add="Add a point"
      placeholder="I tried it on a phone"
      values={value.checklist}
      onChange={(checklist) => change({ checklist })}
      onStep={(checklist) => pick({ checklist })}
    />
    <Group>
      <Toggle
        label="Explain requested changes"
        hint="The work cannot go back without a reason."
        checked={value.needsReason}
        onChange={(needsReason) => pick({ needsReason })}
      />
    </Group>
  </>
)

const Request = ({ value, change, pick }: Props<Start>) => (
  <>
    <Lines
      title="Worth mentioning"
      add="Add a point"
      placeholder="who it is for"
      hint="Shown under the box where you type the request."
      values={value.mentions}
      onChange={(mentions) => change({ mentions })}
      onStep={(mentions) => pick({ mentions })}
    />
    <Next />
  </>
)

const Result = ({ value, change }: Props<End>) => (
  <Group title="Final report">
    <Text
      label="Final report"
      className="min-h-24"
      value={value.report}
      placeholder="What changed, how to try it, and what is left to do"
      onChange={(e) => change({ report: e.target.value })}
    />
  </Group>
)

function Other({ value, change, pick }: Props<RunWorkflow>) {
  const { workflow } = useHere()
  const others = useSession((s) => s.now?.workflows)
    ?.flatMap((card) => card.preview ?? [])
    .filter((w) => w.id !== workflow.id)
  const target = others?.find((w) => w.id === value.workflowId)
  return (
    <>
      <Group>
        <Choice
          label="Workflow"
          value={target?.id}
          options={(others ?? []).map((w): [string, string] => [w.id, w.name])}
          onChange={(workflowId) => pick({ workflowId })}
        />
        {target && (
          <button
            onClick={() => go({ name: "workflow", id: target.id })}
            className="flex h-11 w-full cursor-pointer items-center gap-2 px-3 text-sm text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent"
          >
            <span className="truncate">Open {target.name}</span>
            <ArrowRight className="ml-auto size-4 shrink-0" />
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
          value={value.request}
          placeholder="Fix the bugs found by the review"
          onChange={(e) => change({ request: e.target.value })}
        />
      </Group>
      <Group>
        <Toggle
          label="Wait for its result"
          hint={
            value.doNotWait
              ? "It runs on its own, this workflow goes on."
              : undefined
          }
          checked={!value.doNotWait}
          onChange={(wait) => pick({ doNotWait: !wait })}
        />
      </Group>
      <Next />
    </>
  )
}

type View = readonly [title: string, content: ReactNode]

/** The tabs of a step, by its kind. */
function views(
  { kind }: Step,
  follows: Pick<SettingsProps, "workflow" | "uses">,
  save: (kind: Step["kind"], isTyping: boolean) => void
): View[] {
  const props = <C, T extends object>(of: { case: C; value: T }): Props<T> => {
    const set = (isTyping: boolean) => (d: Partial<T>) =>
      save(
        { ...of, value: { ...of.value, ...d } } as unknown as Step["kind"],
        isTyping
      )
    return { value: of.value, change: set(true), pick: set(false) }
  }
  switch (kind.case) {
    case "start":
      return [["Request", <Request {...props(kind)} />]]
    case "claude":
      return [
        ["Work", <Work {...props(kind)} />],
        ["Permissions", <Permissions {...props(kind)} {...follows} />],
        [
          "Claude",
          <>
            <Claude {...props(kind)} {...follows} />
            <Skills {...props(kind)} {...follows} />
          </>,
        ],
      ]
    case "intersection":
      return [
        ["Paths", <Paths {...props(kind)} />],
        ["Judgement", <Judgement {...props(kind)} />],
      ]
    case "check":
      return [
        ["Commands", <Commands {...props(kind)} />],
        ["On failure", <Failure {...props(kind)} />],
      ]
    case "approval":
      return [
        ["Display", <Display {...props(kind)} />],
        ["Answer", <Answer {...props(kind)} />],
      ]
    case "runWorkflow":
      return [["Start", <Other {...props(kind)} />]]
    case "end":
      return [["Result", <Result {...props(kind)} />]]
    default:
      return []
  }
}

export const useSettingsWidth = () => useWidth("settings", 340, 280)

/** Beside the canvas, or over it on a small screen. */
function Side({
  isLeaving,
  onType,
  children,
  ...props
}: ComponentProps<"aside"> & {
  isLeaving: boolean
  /** A field is entered: what is typed there is undone together. */
  onType: (gesture: string) => void
}) {
  const size = useSettingsWidth()
  return (
    <aside
      style={{ width: size.width }}
      inert={isLeaving}
      className={cn(
        "relative z-20 flex max-w-[calc(100vw-3rem)] shrink-0 animate-in flex-col border-l bg-background duration-300 ease-out fade-in slide-in-from-right-3 max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:shadow-2xl",
        isLeaving &&
          "animate-out duration-200 fill-mode-forwards fade-out slide-out-to-right-3"
      )}
      onFocus={(e) =>
        e.target.matches("input,textarea") && onType(newGesture())
      }
      {...props}
    >
      <Resizer label="Width of the settings" edge="left" size={size} />
      {children}
    </aside>
  )
}

const CloseButton = ({ onClick }: { onClick: () => void }) => (
  <Button
    variant="ghost"
    size="icon-sm"
    aria-label="Close settings"
    onClick={onClick}
  >
    <X />
  </Button>
)

/** What every Claude step of the workflow follows. */
export function WorkflowSettings({
  editor,
  workflow,
  isLeaving,
  onClose,
}: {
  editor: Editor
  workflow: Workflow
  isLeaving: boolean
  onClose: () => void
}) {
  const [gesture, setGesture] = useState("")
  const value = workflow.settings ?? create(ClaudeStepSchema)
  const set = (gesture: string) => (d: Partial<ClaudeStep>) =>
    void editor.setSettings({ ...value, ...d }, gesture)
  const props = { value, change: set(gesture), pick: set("") }
  return (
    <Side
      aria-label="Workflow settings"
      isLeaving={isLeaving}
      onType={setGesture}
    >
      <header className="flex items-center gap-3 border-b px-4 pt-4 pb-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted">
          <SlidersHorizontal className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base leading-6 font-semibold">
            Workflow settings
          </h2>
          <p className="text-xs text-muted-foreground">
            Followed by every Claude step
          </p>
        </div>
        <div className="flex self-start">
          <CloseButton onClick={onClose} />
        </div>
      </header>
      <div className="flex-1 [scrollbar-width:thin] space-y-6 overflow-y-auto p-4">
        <Claude {...props} />
        <Permissions {...props} />
        <Skills {...props} />
      </div>
    </Side>
  )
}

/** The settings of a step. */
export function Settings({
  editor,
  workflow,
  step,
  uses,
  problems,
  isLeaving,
  onDuplicate,
  onDelete,
  onClose,
}: {
  editor: Editor
  workflow: Workflow
  step: Step
  /** What a Claude step uses, once it follows the workflow. */
  uses?: ClaudeStep
  problems: string[]
  isLeaving: boolean
  onDuplicate: () => void
  onDelete: () => void
  onClose: () => void
}) {
  const [gesture, setGesture] = useState("")
  const { icon: Icon, label, tint } = lookOf(step)
  const all: View[] = [
    ...views(
      step,
      { workflow: workflow.settings ?? create(ClaudeStepSchema), uses },
      (kind, isTyping) =>
        void editor.setStep({ ...step, kind }, isTyping ? gesture : "")
    ),
    [
      "Note",
      <Group hint="For the people who read this workflow. Claude does not see it.">
        <Text
          label="Note"
          className="min-h-28"
          value={step.note}
          placeholder="Why this step exists"
          onChange={(e) =>
            void editor.setStep({ ...step, note: e.target.value }, gesture)
          }
        />
      </Group>,
    ],
  ]
  return (
    <Side
      aria-label={`Settings of ${step.name}`}
      isLeaving={isLeaving}
      onType={setGesture}
    >
      <Here
        value={{
          step,
          workflow,
          link: (output, to) => void editor.link(step.id, output, to),
        }}
      >
        <Tabs defaultValue={all[0][0]} className="min-h-0 flex-1 gap-0">
          <header className="flex items-center gap-3 px-4 pt-4 pb-3">
            <span
              className={cn(
                "grid size-10 shrink-0 place-items-center rounded-xl",
                tint
              )}
            >
              <Icon className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <input
                aria-label={
                  step.kind.case === "intersection"
                    ? "Question to settle"
                    : "Name"
                }
                value={step.name}
                placeholder="Untitled"
                onChange={(e) =>
                  void editor.setStep(
                    { ...step, name: e.target.value },
                    gesture
                  )
                }
                className="-ml-1.5 w-full truncate rounded-md bg-transparent px-1.5 text-base leading-6 font-semibold outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              />
              <p className="text-xs text-muted-foreground">{label}</p>
            </div>
            <div className="flex self-start">
              {step.kind.case !== "start" && (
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
                    <DropdownMenuItem onSelect={onDuplicate}>
                      <Copy />
                      Duplicate
                    </DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                      <Trash2 />
                      Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <CloseButton onClick={onClose} />
            </div>
          </header>
          <TabsList
            variant="line"
            className="w-full shrink-0 justify-start gap-4 border-b px-4 group-data-horizontal/tabs:h-10"
          >
            {all.map(([title]) => (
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
            {problems.length > 0 && (
              <ul className="mx-4 mt-4 animate-in space-y-1.5 rounded-xl bg-you/10 px-3 py-2.5 text-sm duration-200 fade-in">
                {problems.map((text) => (
                  <li key={text} className="flex gap-2">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0 text-you" />
                    {text}
                  </li>
                ))}
              </ul>
            )}
            {all.map(([title, content]) => (
              <TabsContent
                key={title}
                value={title}
                className="animate-in space-y-6 p-4 duration-200 fade-in"
              >
                {content}
              </TabsContent>
            ))}
          </div>
        </Tabs>
      </Here>
    </Side>
  )
}
