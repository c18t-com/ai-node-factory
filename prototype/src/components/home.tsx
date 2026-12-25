import {
  ArrowRight,
  Check,
  FileText,
  Split,
  Workflow as WorkflowIcon,
} from "lucide-react"
import { useMemo } from "react"
import { Button } from "@/components/ui/button"
import { isNew } from "@/lib/docs"
import { activity, current, summary, title, type Run } from "@/lib/run"
import { useStore } from "@/lib/store"
import { cn } from "@/lib/utils"
import { outputs, type FlowNode } from "@/lib/workflow"
import { kinds } from "./flow/kinds"
import { RequestBox } from "./request-box"
import { TopBar } from "./shell"

const doingNow = (r: Run) =>
  r.state === "work" && !r.paused ? activity(r) : summary(r)

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

const AROUND = 3

/** The steps behind and ahead. Ahead stops at an intersection: nobody knows the path yet. */
function track(run: Run) {
  const { nodes, edges } = run.workflow
  const find = (id: string) => nodes.find((n) => n.id === id)!
  const behind = run.trail
    .map((id) => edges.find((e) => e.id === id)?.source)
    .filter((id) => id !== undefined)
    .map(find)
  const ahead: FlowNode[] = []
  let at = find(run.at)
  while (ahead.length < AROUND && at.data.kind !== "decision") {
    const next = edges.find(
      (e) => e.source === at.id && e.sourceHandle === outputs(at.data)[0]?.id
    )
    if (!next) break
    at = find(next.target)
    ahead.push(at)
  }
  return { behind, ahead, paths: at.data.kind === "decision" && at }
}

function Stop({
  node,
  done,
  from,
  to,
  hidden,
}: {
  node: FlowNode
  done?: boolean
  from: boolean
  to: boolean
  hidden: boolean
}) {
  const { icon: Icon } = kinds[node.data.kind]
  const line = cn(
    "h-0.5 flex-1",
    done
      ? "bg-done/60"
      : "bg-[repeating-linear-gradient(90deg,var(--border)_0_6px,transparent_6px_11px)]"
  )
  return (
    <span className={cn("min-w-0", hidden && "max-xl:hidden")}>
      <span className="flex items-center">
        <span className={cn(line, !from && "invisible")} />
        <span
          className={cn(
            "grid size-7 place-items-center rounded-full border",
            done
              ? "border-done/60 text-done"
              : "border-dashed text-muted-foreground"
          )}
        >
          {done ? (
            <Check className="size-3.5" />
          ) : (
            <Icon className="size-3.5" />
          )}
        </span>
        <span className={cn(line, !to && "invisible")} />
      </span>
      <span className="line-clamp-2 px-1 pt-1.5 text-center text-xs leading-4 text-muted-foreground">
        {node.data.name}
      </span>
    </span>
  )
}

const columns =
  "grid grid-cols-[minmax(0,1fr)_200px_minmax(0,1fr)] md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_200px_minmax(0,1fr)] xl:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_200px_repeat(3,minmax(0,1fr))]"

function Line({ run }: { run: Run }) {
  const go = useStore((s) => s.go)
  const { behind, ahead, paths } = useMemo(() => track(run), [run])
  const past = behind.slice(-AROUND)
  const { icon: Icon } = kinds[current(run).data.kind]
  const you = run.state === "you" && !run.paused
  const color = run.paused
    ? "border-muted-foreground"
    : { you: "border-you", work: "border-work", done: "border-done" }[run.state]
  const files = run.docs?.filter(isNew).length ?? 0
  return (
    <button
      onClick={() => go({ name: "run", id: run.id })}
      className={cn(
        columns,
        "group w-full items-start px-5 py-5 text-left outline-none hover:bg-accent/40 focus-visible:bg-accent/40"
      )}
    >
      <span className="min-w-0 pr-4 max-md:col-span-full max-md:pb-4">
        <span className="line-clamp-2 text-sm leading-5 font-medium">
          {title(run)}
        </span>
        <span className="block truncate text-xs leading-5 text-muted-foreground">
          {run.parent ? run.request : run.workflow.name}
        </span>
        {files > 0 && (
          <span className="flex items-center gap-1 text-xs text-work">
            <FileText className="size-3.5" />
            {plural(files, "file")} to read
          </span>
        )}
      </span>
      {Array.from({ length: AROUND }, (_, i) => {
        const node = past[i - (AROUND - past.length)]
        const hidden = i < AROUND - 1
        return node ? (
          <Stop
            key={i}
            node={node}
            done
            from={behind.length > AROUND || node !== past[0]}
            to
            hidden={hidden}
          />
        ) : (
          <span key={i} className={cn(hidden && "max-xl:hidden")} />
        )
      })}
      <span
        key={run.at}
        className={cn(
          "-mt-1.5 animate-in rounded-xl border bg-card p-2.5 duration-300 fade-in slide-in-from-left-2",
          color
        )}
      >
        <span className="flex items-center gap-2 text-[13px] leading-5 font-medium">
          <Icon className="size-4 shrink-0" />
          <span className="truncate">{current(run).data.name}</span>
        </span>
        <span
          className={cn(
            "flex items-center gap-1 pt-0.5 text-xs text-muted-foreground",
            you && "text-you"
          )}
        >
          <span className="truncate">{doingNow(run)}</span>
          {you && (
            <ArrowRight className="ml-auto size-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" />
          )}
        </span>
      </span>
      {ahead.map((n, i) => (
        <Stop
          key={i}
          node={n}
          from
          to={i < ahead.length - 1 || (n.data.kind !== "end" && !paths)}
          hidden={i > 0}
        />
      ))}
      {paths && ahead.length < AROUND && (
        <span
          className={cn(
            "flex items-center gap-1.5 pt-1.5 pl-3 text-xs text-muted-foreground",
            ahead.length > 0 && "max-xl:hidden"
          )}
        >
          <Split className="size-3.5 shrink-0 rotate-90" />
          {plural(outputs(paths.data).length, "path")}
        </span>
      )}
    </button>
  )
}

const rank = { you: 0, work: 1, done: 2 }

/** The page to land on: every run on its line, all aligned on what happens now. */
export function Home({ workflow }: { workflow?: string }) {
  const { runs, workflows, go } = useStore()
  const sorted = runs.toSorted((a, b) => rank[a.state] - rank[b.state])
  return (
    <>
      <TopBar>
        <h1 className="flex-1 text-sm font-medium">Home</h1>
        <Button variant="ghost" onClick={() => go({ name: "workflows" })}>
          <WorkflowIcon />
          All workflows
        </Button>
      </TopBar>
      <main className="min-h-0 flex-1 [scrollbar-width:thin] overflow-y-auto">
        <div className="mx-auto max-w-7xl px-6 py-10">
          <div className="max-w-2xl">
            <RequestBox
              workflow={
                workflows.find((w) => w.id === workflow) ?? workflows[0]
              }
              onPick={(id) => go({ name: "home", workflow: id })}
            />
          </div>
          <section className="pt-10" aria-label="Runs">
            {sorted.length > 0 ? (
              <>
                <div
                  aria-hidden
                  className={cn(
                    columns,
                    "px-5 pb-2 text-xs text-muted-foreground max-md:hidden"
                  )}
                >
                  <span>{plural(runs.length, "run")}</span>
                  <span className="text-center xl:col-span-3">Done</span>
                  <span className="text-center font-medium text-foreground">
                    Now
                  </span>
                  <span className="text-center xl:col-span-3">Next</span>
                </div>
                <ul className="divide-y overflow-hidden rounded-2xl border">
                  {sorted.map((r) => (
                    <li key={r.id}>
                      <Line run={r} />
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="rounded-2xl border border-dashed px-6 py-14 text-center text-sm text-muted-foreground">
                Each run will have its line here: the steps already done, where
                Claude is now, and what comes next.
              </p>
            )}
          </section>
        </div>
      </main>
    </>
  )
}
