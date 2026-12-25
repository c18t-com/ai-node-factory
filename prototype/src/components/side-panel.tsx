import {
  Check,
  FileText,
  History,
  LayoutGrid,
  Moon,
  Pause,
  Play,
  Plus,
  Search,
  Sun,
  Workflow as WorkflowIcon,
} from "lucide-react"
import { useContext, useState, type ReactNode } from "react"
import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import { isNew } from "@/lib/docs"
import { current, family, summary, title, type Run } from "@/lib/run"
import { folder } from "@/lib/session"
import { SIDE, useStore, type Page } from "@/lib/store"
import { cn } from "@/lib/utils"
import type { Workflow } from "@/lib/workflow"
import { kinds } from "./flow/kinds"
import { Resizer } from "./resizer"
import { Sidebar } from "./shell"

const rank = { you: 0, work: 1, done: 2 }

/** Runs that need the user first. Those started by another run stay under it. */
function useRuns() {
  const runs = useStore((s) => s.runs)
  const urgency = (r: Run) =>
    Math.min(
      ...family(r.id, runs).map(
        (id) => rank[runs.find((x) => x.id === id)!.state]
      )
    )
  return {
    urgency,
    roots: runs
      .filter((r) => !runs.some((p) => p.id === r.parent))
      .sort((a, b) => urgency(a) - urgency(b)),
    started: (id: string) => runs.filter((r) => r.parent === id),
    waiting: runs.filter((r) => r.state === "you").length,
  }
}

function useVisit() {
  const { toggle } = useContext(Sidebar)
  return (page: Page) => {
    useStore.getState().go(page)
    if (window.innerWidth < 1024) toggle()
  }
}

function Item({
  page,
  className,
  children,
}: {
  page: Extract<Page, { id: string }>
  className?: string
  children: ReactNode
}) {
  const visit = useVisit()
  const here = useStore(
    (s) => s.page.name === page.name && "id" in s.page && s.page.id === page.id
  )
  return (
    <button
      aria-current={here ? "page" : undefined}
      onClick={() => visit(page)}
      className={cn(
        "flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] leading-4.5 transition-colors outline-none hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-sidebar-accent",
        className
      )}
    >
      {children}
    </button>
  )
}

/** The step a run is on, colored by what happens there. */
function RunIcon({ run }: { run: Run }) {
  const { icon, tint } = kinds[current(run).data.kind]
  const Icon = run.paused ? Pause : run.state === "done" ? Check : icon
  return (
    <span
      className={cn(
        "relative grid size-7 shrink-0 place-items-center rounded-md",
        run.paused
          ? "bg-muted text-muted-foreground"
          : {
              you: "bg-you/15 text-you",
              work: tint,
              done: "bg-done/15 text-done",
            }[run.state]
      )}
    >
      <Icon className="size-3.5" />
      {run.state === "you" && !run.paused && (
        <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-you ring-2 ring-sidebar" />
      )}
      {run.state === "work" && !run.paused && (
        <span className="absolute inset-0 animate-pulse rounded-md ring-1 ring-current/60" />
      )}
    </span>
  )
}

const Status = ({ run }: { run: Run }) => (
  <span
    className={cn(
      "block truncate text-xs leading-4 text-muted-foreground",
      run.state === "you" && !run.paused && "text-you"
    )}
  >
    {summary(run)}
  </span>
)

function ToRead({ run }: { run: Run }) {
  const count = run.docs?.filter(isNew).length
  if (!count) return null
  return (
    <span
      title={`${count} to read`}
      className="flex shrink-0 items-center gap-1 text-xs text-work tabular-nums"
    >
      <FileText className="size-3.5" />
      {count}
    </span>
  )
}

function RunRow({ run }: { run: Run }) {
  const { started } = useRuns()
  const children = started(run.id)
  return (
    <li>
      <Item page={{ name: "run", id: run.id }}>
        <RunIcon run={run} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{title(run)}</span>
          <Status run={run} />
        </span>
        <ToRead run={run} />
      </Item>
      {children.length > 0 && (
        <ul className="ml-5.5 border-l pl-1.5">
          {children.map((r) => (
            <RunRow key={r.id} run={r} />
          ))}
        </ul>
      )}
    </li>
  )
}

function WorkflowRow({ workflow: w }: { workflow: Workflow }) {
  const visit = useVisit()
  return (
    <li className="group/row relative">
      <Item page={{ name: "edit", id: w.id }} className="pr-9">
        <span className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
          <WorkflowIcon className="size-3.5" />
        </span>
        <span className="min-w-0 flex-1 truncate">{w.name || "Untitled"}</span>
        <span className="text-xs text-muted-foreground tabular-nums group-focus-within/row:opacity-0 group-hover/row:opacity-0">
          {w.nodes.length}
        </span>
      </Item>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Run ${w.name}`}
        title="Run it"
        className="absolute top-1/2 right-1.5 -translate-y-1/2 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"
        onClick={() => visit({ name: "home", workflow: w.id })}
      >
        <Play />
      </Button>
    </li>
  )
}

function AddWorkflow() {
  const add = useStore((s) => s.addWorkflow)
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="New workflow"
      title="New workflow"
      className="text-muted-foreground"
      onClick={() => add()}
    >
      <Plus />
    </Button>
  )
}

const Empty = ({ children }: { children: ReactNode }) => (
  <p className="px-2 py-1 text-xs text-muted-foreground">{children}</p>
)

const scroll = "min-h-0 flex-1 [scrollbar-width:thin] overflow-y-auto"

/** One list at a time, with a search. */
function Browser({ section }: { section: "runs" | "workflows" }) {
  const { roots, urgency } = useRuns()
  const workflows = useStore((s) => s.workflows)
  const [search, setSearch] = useState("")
  const match = (text: string) =>
    text.toLowerCase().includes(search.trim().toLowerCase())
  const runs = roots.filter((r) => match(title(r)))
  const flows = workflows.filter((w) => match(w.name))
  const empty = section === "runs" ? !runs.length : !flows.length
  const groups: [string, Run[]][] = [
    ["Needs you", runs.filter((r) => urgency(r) === rank.you)],
    ["Running", runs.filter((r) => urgency(r) === rank.work)],
    ["Finished", runs.filter((r) => urgency(r) === rank.done)],
  ]
  return (
    <>
      <label className="mx-2.5 mb-2 flex h-8 items-center gap-2 rounded-lg bg-sidebar-accent/60 px-2.5 text-muted-foreground focus-within:ring-2 focus-within:ring-ring">
        <Search className="size-3.5" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label={`Search ${section}`}
          placeholder={`Search ${section}`}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
        />
      </label>
      <div className={cn(scroll, "space-y-3 px-2.5 pb-2")}>
        {empty && (
          <Empty>
            {search ? "Nothing with that name" : "Nothing here yet"}
          </Empty>
        )}
        {section === "runs" ? (
          groups.map(
            ([name, list]) =>
              list.length > 0 && (
                <section key={name}>
                  <h3 className="px-2 pb-1 text-xs text-muted-foreground">
                    {name}
                  </h3>
                  <ul className="space-y-px">
                    {list.map((r) => (
                      <RunRow key={r.id} run={r} />
                    ))}
                  </ul>
                </section>
              )
          )
        ) : (
          <ul className="space-y-px">
            {flows.map((w) => (
              <WorkflowRow key={w.id} workflow={w} />
            ))}
          </ul>
        )}
      </div>
    </>
  )
}

const Mark = () => (
  <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-work text-background">
    <WorkflowIcon className="size-4" />
  </span>
)

function Theme() {
  const { theme, setTheme } = useTheme()
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="text-muted-foreground"
      aria-label="Switch between light and dark"
      onClick={() => setTheme(theme === "light" ? "dark" : "light")}
    >
      {theme === "light" ? <Moon /> : <Sun />}
    </Button>
  )
}

export function SidePanel() {
  const { open, toggle } = useContext(Sidebar)
  const visit = useVisit()
  const { waiting } = useRuns()
  const pageName = useStore((s) => s.page.name)
  const [section, setSection] = useState<"runs" | "workflows">(
    pageName === "edit" || pageName === "workflows" ? "workflows" : "runs"
  )
  const side = useStore((s) => s.side)
  const { resizeSide } = useStore.getState()
  return (
    <div className="relative flex shrink-0 max-lg:absolute max-lg:inset-y-0 max-lg:left-0 max-lg:z-40 has-[[role=separator]:active]:[&>div]:transition-none">
      <nav
        aria-label="Sections"
        className={cn(
          "flex w-13 shrink-0 flex-col items-center gap-1 border-r bg-sidebar py-3.5",
          !open && "max-lg:hidden"
        )}
      >
        <button
          aria-label="Home"
          title="Home"
          aria-current={pageName === "home" ? "page" : undefined}
          onClick={() => visit({ name: "home" })}
          className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Mark />
        </button>
        <Button
          size="icon"
          variant="secondary"
          aria-label="New run"
          title="New run"
          className="mt-3 mb-2"
          onClick={() => {
            visit({ name: "home" })
            // Already there: only the field is missing.
            document.getElementById("request")?.focus()
          }}
        >
          <Plus />
        </Button>
        {(["runs", "workflows"] as const).map((s) => {
          const Icon = { runs: History, workflows: WorkflowIcon }[s]
          const label = { runs: "Runs", workflows: "Workflows" }[s]
          const on = open && section === s
          return (
            <button
              key={s}
              aria-label={label}
              title={label}
              aria-pressed={on}
              onClick={() => {
                setSection(s)
                if (!open || on) toggle()
              }}
              className="relative grid size-9 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-sidebar-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-sidebar-accent aria-pressed:text-foreground"
            >
              <Icon className="size-4.5" />
              {s === "runs" && waiting > 0 && (
                <span className="absolute top-0.5 right-0.5 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-you px-0.5 text-[10px] font-semibold text-black tabular-nums ring-2 ring-sidebar">
                  {waiting}
                </span>
              )}
            </button>
          )
        })}
        <span className="flex-1" />
        <Theme />
      </nav>
      <div
        inert={!open}
        style={{ width: open ? side : 0 }}
        className="overflow-hidden transition-[width] duration-350 ease-[cubic-bezier(0.16,1,0.3,1)] max-lg:shadow-2xl"
      >
        <nav
          style={{ width: side }}
          className={cn(
            "flex h-full flex-col border-r bg-sidebar transition-[opacity,translate] duration-350 ease-[cubic-bezier(0.16,1,0.3,1)]",
            !open && "-translate-x-10 opacity-0"
          )}
          aria-label="Runs and workflows"
        >
          <div className="flex h-14 shrink-0 items-center justify-between px-3.5">
            <div className="min-w-0">
              <p className="truncate text-sm leading-5 font-semibold tracking-tight">
                {folder}
              </p>
              <h2 className="text-xs leading-4 text-muted-foreground">
                {{ runs: "Runs", workflows: "Workflows" }[section]}
              </h2>
            </div>
            {section === "workflows" && (
              <div className="flex">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="All workflows"
                  title="All workflows"
                  className="text-muted-foreground"
                  onClick={() => visit({ name: "workflows" })}
                >
                  <LayoutGrid />
                </Button>
                <AddWorkflow />
              </div>
            )}
          </div>
          <Browser key={section} section={section} />
        </nav>
      </div>
      {open && (
        <Resizer
          label="Width of the sidebar"
          edge="right"
          value={side}
          min={220}
          offset={52}
          onResize={resizeSide}
          onReset={() => resizeSide(SIDE)}
        />
      )}
    </div>
  )
}
