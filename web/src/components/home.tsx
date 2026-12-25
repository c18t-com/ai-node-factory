import { ArrowRight, Check, Split, Workflow as Icon } from "lucide-react"
import { useDeferredValue } from "react"
import { Button } from "@/components/ui/button"
import { RunState, type RunLine } from "@/gen/factory/v1/session_service_pb"
import type { Step } from "@/gen/factory/v1/workflow_pb"
import { to } from "@/lib/address"
import { useSession } from "@/lib/session"
import { lookOf, plural } from "@/lib/steps"
import { cn } from "@/lib/utils"
import { NoWorkflow } from "./add-workflow"
import { Actions, TopBar } from "./frame"
import { Moving } from "./motion"
import { tones } from "./run-state"
import { RequestBox } from "./start"

const AROUND = 3

function Stop({
  step,
  done,
  from,
  to,
  hidden,
}: {
  step: Step
  done?: boolean
  from: boolean
  to: boolean
  hidden: boolean
}) {
  const { icon: Icon } = lookOf(step)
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
        <span className="sr-only">{done ? "Done:" : "Next:"}</span> {step.name}
      </span>
    </span>
  )
}

const columns =
  "grid grid-cols-[minmax(0,1fr)_200px_minmax(0,1fr)] md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_200px_minmax(0,1fr)] xl:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_200px_repeat(3,minmax(0,1fr))]"

function Line({ line }: { line: RunLine }) {
  const { done, current, next, paths, state } = line
  const past = done.slice(-AROUND)
  const { icon: Icon } = lookOf(current)
  const waits = state === RunState.WAITING
  return (
    <a
      {...to({ name: "run", id: line.id })}
      className={cn(
        columns,
        "group w-full items-start px-5 py-5 text-left transition-colors outline-none hover:bg-accent/40 focus-visible:bg-accent/40"
      )}
    >
      <span className="min-w-0 pr-4 max-md:col-span-full max-md:pb-4">
        <span className="line-clamp-2 text-sm leading-5 font-medium">
          {line.title}
        </span>
        <span className="block truncate text-xs leading-5 text-muted-foreground">
          {line.workflow}
        </span>
      </span>
      {Array.from({ length: AROUND }, (_, i) => {
        const step = past[i - (AROUND - past.length)]
        const hidden = i < AROUND - 1
        return step ? (
          <Stop
            key={step.id}
            step={step}
            done
            from={done.length > AROUND || step !== past[0]}
            to
            hidden={hidden}
          />
        ) : (
          <span
            key={i}
            className={cn("max-md:hidden", hidden && "max-xl:hidden")}
          />
        )
      })}
      <span
        key={current?.id}
        className={cn(
          "-mt-1.5 animate-in rounded-xl border bg-card p-2.5 transition-colors duration-300 fade-in slide-in-from-left-2",
          tones[state].border
        )}
      >
        <span className="flex items-center gap-2 text-[13px] leading-5 font-medium">
          <Icon className="size-4 shrink-0" />
          <span className="truncate">
            <span className="sr-only">Now:</span> {current?.name}
          </span>
        </span>
        <span
          className={cn(
            "flex items-center gap-1 pt-0.5 text-xs text-muted-foreground",
            waits && "text-you"
          )}
        >
          <span className="truncate">
            {state === RunState.WORKING ? "Claude is working" : line.status}
          </span>
          {waits && (
            <ArrowRight className="ml-auto size-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" />
          )}
        </span>
      </span>
      {next.map((step, i) => (
        <Stop
          key={i}
          step={step}
          from
          to={i < next.length - 1 || (step.kind.case !== "end" && !paths)}
          hidden={i > 0}
        />
      ))}
      {paths > 0 && (
        <span
          className={cn(
            "flex items-center gap-1.5 pt-1.5 pl-3 text-xs text-muted-foreground",
            next.length > 0 && "max-xl:hidden"
          )}
        >
          <Split className="size-3.5 shrink-0 rotate-90" />
          {plural(paths, "path")} possible
        </span>
      )}
    </a>
  )
}

function Lines({ lines }: { lines: RunLine[] }) {
  if (lines.length === 0)
    return (
      <p className="rounded-2xl border border-dashed px-6 py-14 text-center text-sm text-muted-foreground">
        Each run will have its line here: the steps already done, where Claude
        is now, and what comes next.
      </p>
    )
  return (
    <>
      <div
        aria-hidden
        className={cn(
          columns,
          "px-5 pb-2 text-xs text-muted-foreground max-md:hidden"
        )}
      >
        <span>{plural(lines.length, "run")}</span>
        <span className="text-center xl:col-span-3">Done</span>
        <span className="text-center font-medium text-foreground">Now</span>
        <span className="text-center xl:col-span-3">Next</span>
      </div>
      <ul className="divide-y overflow-hidden rounded-2xl border">
        {lines.map((line) => (
          <Moving key={line.id}>
            <li>
              <Line line={line} />
            </li>
          </Moving>
        ))}
      </ul>
    </>
  )
}

/** The page to land on: every run on its line, all aligned on what happens now. */
export function Home() {
  const now = useDeferredValue(useSession((s) => s.now))
  return (
    <>
      <TopBar>
        <h1 className="flex-1 text-sm font-medium">Home</h1>
        <Button asChild variant="ghost">
          <a {...to({ name: "workflows" })}>
            <Icon />
            All workflows
          </a>
        </Button>
      </TopBar>
      <main className="min-h-0 flex-1 [scrollbar-width:thin] overflow-y-auto">
        <div className="mx-auto max-w-7xl px-6 py-10">
          <div className="max-w-2xl">
            <Actions>
              {now?.workflows.length === 0 ? <NoWorkflow /> : <RequestBox />}
            </Actions>
          </div>
          <section className="pt-10" aria-label="Runs">
            {now && <Lines lines={now.runs} />}
          </section>
        </div>
      </main>
    </>
  )
}
