import {
  ArrowRight,
  Eye,
  FileText,
  Pencil,
  Terminal,
  Workflow,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Action_Kind as Kind,
  Action_Outcome as Outcome,
  type Action,
} from "@/gen/factory/v1/run_pb"
import type { Step } from "@/gen/factory/v1/workflow_pb"
import { lookOf } from "@/lib/steps"
import { cn } from "@/lib/utils"

const fileName = (path: string) => path.split("/").at(-1)

/** A file with an eye when it is read, a pencil when it is edited, or a terminal for a command. */
function ActionIcon({ kind, live }: { kind: Kind; live?: boolean }) {
  if (kind === Kind.WORKFLOW)
    return (
      <span className="grid size-7 shrink-0 place-items-center rounded-md bg-nested/15 text-nested">
        <Workflow className={cn("size-4", live && "live-run")} />
      </span>
    )
  if (kind === Kind.COMMAND)
    return (
      <span className="grid size-7 shrink-0 place-items-center rounded-md bg-check/15 text-check">
        <Terminal className={cn("size-4", live && "live-run")} />
      </span>
    )
  const reads = kind === Kind.READ
  const Badge = reads ? Eye : Pencil
  return (
    <span className="relative grid size-7 shrink-0 place-items-center">
      <FileText className="size-5.5 text-muted-foreground" strokeWidth={1.5} />
      <span
        className={cn(
          "absolute -right-0.5 -bottom-0.5 grid size-4.5 place-items-center rounded-full border-2 border-popover text-background",
          reads ? "bg-work" : "bg-you"
        )}
      >
        <Badge
          className={cn(
            "size-2.5",
            live && (reads ? "live-read" : "live-edit")
          )}
          strokeWidth={2.75}
        />
      </span>
    </span>
  )
}

const verbs: Partial<Record<Kind, string>> = {
  [Kind.READ]: "Reading",
  [Kind.EDIT]: "Editing",
  [Kind.COMMAND]: "Running",
  [Kind.WORKFLOW]: "Waiting for",
}

export const doingText = (action: Action | undefined) =>
  action?.outcome === Outcome.UNSPECIFIED
    ? `${verbs[action.kind]} ${action.target}`
    : "Thinking"

const SHOWN = 4

/** Pops beside a step with what Claude does now, above the last things it did. */
export function Live({ actions }: { actions: Action[] }) {
  const last = actions.at(-1)
  const now = last?.outcome === Outcome.UNSPECIFIED ? last : undefined
  const before = now ? actions.slice(0, -1) : actions
  return (
    <div
      aria-label="What Claude is doing"
      role="group"
      className="pointer-events-none absolute top-1.5 left-[calc(100%-18px)] z-10 w-max space-y-1.5"
    >
      <div
        key={now?.id ?? `thinking ${actions.length}`}
        className="live-pop flex h-12 w-fit max-w-80 items-center gap-2.5 rounded-2xl border bg-popover pr-4 pl-2.5 text-[13px] shadow-xl"
      >
        {now ? (
          <>
            <ActionIcon kind={now.kind} live />
            <span className="truncate font-mono" title={now.target}>
              <span className="sr-only">{verbs[now.kind]} </span>
              {now.target}
            </span>
          </>
        ) : (
          <>
            <span className="flex gap-1 px-1" aria-hidden>
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className="live-dot size-2 rounded-full bg-work"
                  style={{ animationDelay: `${i * 160}ms` }}
                />
              ))}
            </span>
            <span className="live-think font-medium">Thinking</span>
          </>
        )}
      </div>
      <div className="flex gap-1 pl-5">
        {before.slice(-SHOWN).map((a) => (
          <span
            key={a.id}
            className="live-count rounded-lg border bg-popover p-0.5 shadow-md"
          >
            <ActionIcon kind={a.kind} />
          </span>
        ))}
        {before.length > SHOWN && (
          <span className="grid h-8.5 place-items-center rounded-lg border bg-popover px-2 text-xs text-muted-foreground tabular-nums shadow-md">
            +{before.length - SHOWN}
          </span>
        )}
      </div>
    </div>
  )
}

function Lines({ actions }: { actions: Action[] }) {
  const added = actions.reduce((sum, a) => sum + a.added, 0)
  const removed = actions.reduce((sum, a) => sum + a.removed, 0)
  if (!added && !removed) return null
  return (
    <span className="font-mono text-xs tabular-nums">
      <span className="text-done">+{added}</span>{" "}
      <span className="text-destructive">-{removed}</span>
    </span>
  )
}

/** What a step did so far, as small counters. */
export function Counts({ actions }: { actions: Action[] }) {
  if (actions.length === 0) return null
  const of = (kind: Kind) => actions.filter((a) => a.kind === kind)
  const files = (kind: Kind) => new Set(of(kind).map((a) => a.target)).size
  const counts = [
    { icon: Eye, n: files(Kind.READ), word: "read", color: "text-work" },
    { icon: Pencil, n: files(Kind.EDIT), word: "edited", color: "text-you" },
    {
      icon: Terminal,
      n: of(Kind.COMMAND).length,
      word: "run",
      color: "text-check",
    },
    {
      icon: Workflow,
      n: of(Kind.WORKFLOW).length,
      word: "started",
      color: "text-nested",
    },
  ]
  return (
    <span className="flex shrink-0 items-center gap-2.5 text-xs">
      {counts.map(
        ({ icon: Icon, n, word, color }) =>
          n > 0 && (
            <span
              key={word + n}
              className="live-count flex items-center gap-1 tabular-nums"
              title={`${n} ${word}`}
            >
              <Icon className={cn("size-3.5", color)} aria-hidden />
              {n}
              <span className="sr-only">{word}</span>
            </span>
          )
      )}
      <Lines actions={actions} />
    </span>
  )
}

const tabs = [
  { kind: Kind.EDIT, name: "Edited" },
  { kind: Kind.READ, name: "Read" },
  { kind: Kind.COMMAND, name: "Ran" },
  { kind: Kind.WORKFLOW, name: "Started" },
]

const folderOf = (path: string) =>
  path.split("/").slice(0, -1).join("/") || "Project root"

function Row({ kind, actions }: { kind: Kind; actions: Action[] }) {
  const last = actions[actions.length - 1]
  const isFile = kind === Kind.READ || kind === Kind.EDIT
  return (
    <li className="flex items-center gap-2.5 px-3 py-2">
      <ActionIcon kind={kind} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-mono text-xs" title={last.target}>
          {isFile ? fileName(last.target) : last.target}
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {isFile
            ? folderOf(last.target)
            : last.outcome === Outcome.FAILED
              ? "Failed"
              : last.outcome === Outcome.DONE
                ? "Done"
                : "In progress"}
        </span>
      </span>
      {actions.length > 1 && (
        <span className="text-xs text-muted-foreground tabular-nums">
          {actions.length} times
        </span>
      )}
      <Lines actions={actions} />
      {last.outcome === Outcome.FAILED && (
        <X className="size-4 shrink-0 text-destructive" aria-hidden />
      )}
    </li>
  )
}

/** Everything a step did, all its visits together. */
export function StepHistory({
  step,
  actions,
  onClose,
  onOpenRun,
}: {
  step: Step
  actions: Action[]
  onClose: () => void
  /** Goes to the run that this step started. */
  onOpenRun?: () => void
}) {
  const { icon: Icon, tint } = lookOf(step)
  const views = tabs
    .map(({ kind, name }) => ({
      kind,
      name,
      // The same target several times counts once, with its total.
      rows: [
        ...Map.groupBy(
          actions.filter((a) => a.kind === kind),
          (a) => a.target
        ).entries(),
      ],
    }))
    .filter((v) => v.rows.length > 0)
  return (
    <aside
      aria-label={`History of ${step.name}`}
      className="absolute inset-y-4 right-4 z-10 flex h-fit max-h-[calc(100%-2rem)] w-84 max-w-[calc(100%-2rem)] flex-col overflow-hidden rounded-xl border bg-popover shadow-2xl"
    >
      <header className="flex items-center gap-2.5 p-3">
        <span className={cn("grid size-8 place-items-center rounded-lg", tint)}>
          <Icon className="size-4" />
        </span>
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium">
          {step.name}
        </h2>
        <Lines actions={actions} />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close history"
          onClick={onClose}
        >
          <X />
        </Button>
      </header>
      {views.length === 0 ? (
        <p className="border-t p-4 text-sm text-muted-foreground">
          Claude has not read, edited or run anything here.
        </p>
      ) : (
        <Tabs defaultValue={String(views[0].kind)} className="min-h-0 gap-0">
          <TabsList
            variant="line"
            className="w-full shrink-0 justify-start gap-4 border-b px-3 group-data-horizontal/tabs:h-9"
          >
            {views.map(({ kind, name, rows }) => (
              <TabsTrigger
                key={kind}
                value={String(kind)}
                className="h-full flex-none px-0 group-data-horizontal/tabs:after:bottom-[-4px]"
              >
                {name}
                <span className="text-xs text-muted-foreground tabular-nums">
                  {rows.length}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
          {views.map(({ kind, rows }) => (
            <TabsContent
              key={kind}
              value={String(kind)}
              className="[scrollbar-width:thin] overflow-y-auto"
            >
              <ul className="divide-y">
                {rows.map(([target, list]) => (
                  <Row key={target} kind={kind} actions={list} />
                ))}
              </ul>
            </TabsContent>
          ))}
        </Tabs>
      )}
      {onOpenRun && (
        <Button
          variant="ghost"
          className="h-10 shrink-0 justify-between rounded-none border-t px-3"
          onClick={onOpenRun}
        >
          Open its run
          <ArrowRight />
        </Button>
      )}
    </aside>
  )
}
