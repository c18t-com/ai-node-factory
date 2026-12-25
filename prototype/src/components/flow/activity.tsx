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
import { cn } from "@/lib/utils"
import type { Action, Doing, FlowNode } from "@/lib/workflow"
import { kinds } from "./kinds"

const verbs = { read: "Read", edit: "Edited", run: "Ran", workflow: "Started" }
const fileName = (path: string) => path.split("/").at(-1)

/** A file with an eye when it is read, a pencil when it is edited, or a terminal for a command. */
function ActionIcon({ kind, live }: { kind: Action["kind"]; live?: boolean }) {
  if (kind === "workflow")
    return (
      <span className="grid size-7 shrink-0 place-items-center rounded-md bg-nested/15 text-nested">
        <Workflow className={cn("size-4", live && "live-run")} />
      </span>
    )
  if (kind === "run")
    return (
      <span className="grid size-7 shrink-0 place-items-center rounded-md bg-check/15 text-check">
        <Terminal className={cn("size-4", live && "live-run")} />
      </span>
    )
  const Badge = kind === "read" ? Eye : Pencil
  return (
    <span className="relative grid size-7 shrink-0 place-items-center">
      <FileText className="size-5.5 text-muted-foreground" strokeWidth={1.5} />
      <span
        className={cn(
          "absolute -right-0.5 -bottom-0.5 grid size-4.5 place-items-center rounded-full border-2 border-popover text-background",
          kind === "read" ? "bg-work" : "bg-you"
        )}
      >
        <Badge
          className={cn("size-2.5", live && `live-${kind}`)}
          strokeWidth={2.75}
        />
      </span>
    </span>
  )
}

/** Pops beside a step with what Claude is doing now, above the last files it touched. */
export function Live({ doing, actions }: { doing: Doing; actions: Action[] }) {
  const now = doing.count ?? 1
  const before =
    actions.at(-now)?.target === doing.target ? actions.slice(0, -now) : actions
  return (
    <div className="pointer-events-none absolute top-1.5 left-[calc(100%-18px)] z-10 w-max space-y-1.5">
      <div
        key={`${actions.length} ${doing.kind} ${doing.target}`}
        className="live-pop flex h-12 w-fit max-w-80 items-center gap-2.5 rounded-2xl border bg-popover pr-4 pl-2.5 text-[13px] shadow-xl"
      >
        {doing.kind === "think" ? (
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
        ) : (
          <>
            <ActionIcon kind={doing.kind} live />
            <span className="truncate font-mono">
              {doing.kind === "read" || doing.kind === "edit"
                ? fileName(doing.target ?? "")
                : doing.target}
            </span>
            {now > 1 && (
              <span className="shrink-0 text-muted-foreground">
                and {now - 1} more
              </span>
            )}
          </>
        )}
      </div>
      <div className="flex gap-1 pl-5">
        {before.slice(-4).map((a, i) => (
          <span
            key={Math.max(0, before.length - 4) + i}
            className="live-count rounded-lg border bg-popover p-0.5 shadow-md"
          >
            <ActionIcon kind={a.kind} />
          </span>
        ))}
        {before.length > 4 && (
          <span className="grid h-8.5 place-items-center rounded-lg border bg-popover px-2 text-xs text-muted-foreground tabular-nums shadow-md">
            +{before.length - 4}
          </span>
        )}
      </div>
    </div>
  )
}

const total = (list: Action[], key: "added" | "removed") =>
  list.reduce((sum, a) => sum + (a[key] ?? 0), 0)

function Lines({ actions }: { actions: Action[] }) {
  const [added, removed] = [total(actions, "added"), total(actions, "removed")]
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
  const files = (kind: Action["kind"]) =>
    new Set(actions.filter((a) => a.kind === kind).map((a) => a.target)).size
  const counts = [
    [Eye, files("read"), "read", "text-work"],
    [Pencil, files("edit"), "edited", "text-you"],
    [
      Terminal,
      actions.filter((a) => a.kind === "run").length,
      "run",
      "text-check",
    ],
    [
      Workflow,
      actions.filter((a) => a.kind === "workflow").length,
      "started",
      "text-nested",
    ],
  ] as const
  return (
    <span className="flex shrink-0 items-center gap-2.5 text-xs">
      {counts.map(
        ([Icon, n, word, color]) =>
          n > 0 && (
            <span
              key={word + n}
              className="live-count flex items-center gap-1 tabular-nums"
              title={`${n} ${word}`}
            >
              <Icon className={cn("size-3.5", color)} />
              {n}
            </span>
          )
      )}
      <Lines actions={actions} />
    </span>
  )
}

/** The counters at the bottom of a card: opens the history of the step. */
export function Tally({ actions, name }: { actions: Action[]; name: string }) {
  return (
    <button
      aria-label={`History of ${name}`}
      className="mt-auto flex h-9 w-full shrink-0 cursor-pointer items-center border-t px-3 outline-none last:rounded-b-xl hover:bg-accent focus-visible:bg-accent"
    >
      <Counts actions={actions} />
    </button>
  )
}

/** The same target several times counts once, with its total. */
function merge(actions: Action[]) {
  return [...Map.groupBy(actions, (a) => a.target)].map(([target, list]) => ({
    target,
    list,
    last: list.at(-1)!,
  }))
}
const folder = (path: string) =>
  path.split("/").slice(0, -1).join("/") || "Project root"

/** Everything a step did: files by folder, commands in order. */
export function History({
  node,
  actions,
  onClose,
  onOpen,
}: {
  node: FlowNode
  actions: Action[]
  onClose: () => void
  /** Goes to the run this step started. */
  onOpen?: () => void
}) {
  const { icon: Icon, tint } = kinds[node.data.kind]
  const views = (["edit", "read", "run", "workflow"] as const)
    .map((kind) => ({
      kind,
      rows: merge(actions.filter((a) => a.kind === kind)),
    }))
    .filter((v) => v.rows.length > 0)
  return (
    <aside
      aria-label={`History of ${node.data.name}`}
      className="absolute inset-y-4 right-4 z-10 flex h-fit max-h-[calc(100%-2rem)] w-84 max-w-[calc(100%-2rem)] animate-in flex-col overflow-hidden rounded-xl border bg-popover shadow-2xl duration-300 ease-out fade-in slide-in-from-right-6"
    >
      <header className="flex items-center gap-2.5 p-3">
        <span className={cn("grid size-8 place-items-center rounded-lg", tint)}>
          <Icon className="size-4" />
        </span>
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium">
          {node.data.name}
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
        <Tabs defaultValue={views[0].kind} className="min-h-0 gap-0">
          <TabsList
            variant="line"
            className="w-full shrink-0 justify-start gap-4 border-b px-3 group-data-horizontal/tabs:h-9"
          >
            {views.map(({ kind, rows }) => (
              <TabsTrigger
                key={kind}
                value={kind}
                className="h-full flex-none px-0 group-data-horizontal/tabs:after:bottom-[-4px]"
              >
                {verbs[kind]}
                <span className="text-xs text-muted-foreground tabular-nums">
                  {rows.length}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
          {views.map(({ kind, rows }) => (
            <TabsContent
              key={kind}
              value={kind}
              className="[scrollbar-width:thin] overflow-y-auto p-2"
            >
              {[
                ...Map.groupBy(rows, (r) =>
                  kind === "read" || kind === "edit" ? folder(r.target) : ""
                ),
              ].map(([name, list]) => (
                <section key={name} className="pb-2 last:pb-0">
                  {name && (
                    <h3 className="truncate px-2 pt-1 pb-0.5 text-xs text-muted-foreground">
                      {name}
                    </h3>
                  )}
                  <ul>
                    {list.map(({ target, list: times, last }) => (
                      <li
                        key={target}
                        className="flex h-8 items-center gap-2 rounded-md px-2 font-mono text-xs"
                      >
                        <span
                          className="min-w-0 flex-1 truncate"
                          title={target}
                        >
                          {name ? fileName(target) : target}
                        </span>
                        {times.length > 1 && (
                          <span className="font-sans text-muted-foreground">
                            {times.length} times
                          </span>
                        )}
                        {last.failed && (
                          <span className="font-sans text-destructive">
                            Failed
                          </span>
                        )}
                        <Lines actions={times} />
                        <time className="text-muted-foreground tabular-nums">
                          {last.time}
                        </time>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </TabsContent>
          ))}
        </Tabs>
      )}
      {onOpen && (
        <Button variant="secondary" className="m-3 mt-1.5" onClick={onOpen}>
          Open its run
          <ArrowRight />
        </Button>
      )}
    </aside>
  )
}
