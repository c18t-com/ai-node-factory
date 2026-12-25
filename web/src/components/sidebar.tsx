import {
  Bell,
  BellRing,
  Check,
  History,
  LayoutGrid,
  Moon,
  Pause,
  Play,
  Plus,
  Search,
  Square,
  Sun,
  Workflow as WorkflowIcon,
} from "lucide-react"
import { useDeferredValue, useEffect, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import {
  RunState,
  Theme,
  type RunLine,
  type SearchResponse,
  type WorkflowCard,
} from "@/gen/factory/v1/session_service_pb"
import { address, go, to, usePage, type Page } from "@/lib/address"
import { turnNotifications } from "@/lib/notify"
import { session } from "@/lib/server"
import {
  arrange,
  foldSidebar,
  uncover,
  useArrangement,
  useSession,
  useSidebarFolded,
  useWidth,
} from "@/lib/session"
import { lookOf } from "@/lib/steps"
import { cn } from "@/lib/utils"
import { createWorkflow } from "./add-workflow"
import { Actions } from "./frame"
import { Moving } from "./motion"
import { Resizer } from "./resizer"
import { tones } from "./run-state"
import { useDark } from "./theme"
import { chooseWorkflow } from "./workflows"

type Section = "runs" | "workflows"

function Item({
  page,
  className,
  children,
}: {
  page: Page
  className?: string
  children: ReactNode
}) {
  // The entry answers the click at once, the screen follows when it is ready.
  const here = usePage(
    (s) =>
      s.page.name === page.name &&
      address({ ...s.page, file: undefined } as Page) === address(page)
  )
  const link = to(page)
  return (
    <a
      href={link.href}
      aria-current={here ? "page" : undefined}
      onClick={(e) => {
        link.onClick(e)
        uncover()
      }}
      className={cn(
        "flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] leading-4.5 transition-colors outline-none hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-sidebar-accent",
        className
      )}
    >
      {children}
    </a>
  )
}

const stateIcons: Partial<Record<RunState, typeof Pause>> = {
  [RunState.PAUSED]: Pause,
  [RunState.FINISHED]: Check,
  [RunState.STOPPED]: Square,
}

/** The step a run is on, colored by what happens there. */
function RunIcon({ line }: { line: RunLine }) {
  const Icon = stateIcons[line.state] ?? lookOf(line.current).icon
  return (
    <span
      className={cn(
        "relative grid size-7 shrink-0 place-items-center rounded-md transition-colors duration-300",
        tones[line.state].tint
      )}
    >
      <Icon className="size-3.5" />
      {line.state === RunState.WAITING && (
        <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-you ring-2 ring-sidebar" />
      )}
      {line.state === RunState.WORKING && (
        <span className="absolute inset-0 animate-pulse rounded-md ring-1 ring-current/60" />
      )}
    </span>
  )
}

function RunRow({ line, all }: { line: RunLine; all: RunLine[] }) {
  const started = all.filter((r) => r.parent === line.id)
  return (
    <li>
      <Item page={{ name: "run", id: line.id }}>
        <RunIcon line={line} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{line.title}</span>
          <span
            className={cn(
              "block truncate text-xs leading-4 text-muted-foreground",
              line.state === RunState.WAITING && "text-you"
            )}
          >
            {line.status}
          </span>
        </span>
      </Item>
      {started.length > 0 && (
        <ul className="ml-5.5 border-l pl-1.5">
          {started.map((r) => (
            <RunRow key={r.id} line={r} all={all} />
          ))}
        </ul>
      )}
    </li>
  )
}

const groups: { name: string; states: RunState[] }[] = [
  { name: "Waiting for you", states: [RunState.WAITING] },
  { name: "In progress", states: [RunState.WORKING] },
  { name: "Waiting for their turn", states: [RunState.QUEUED] },
  { name: "Paused", states: [RunState.PAUSED] },
  { name: "Finished", states: [RunState.FINISHED, RunState.STOPPED] },
]

function RunList({ lines }: { lines: RunLine[] }) {
  // Runs started by another one stay under it.
  const roots = lines.filter((r) => !lines.some((p) => p.id === r.parent))
  return groups.map(({ name, states }) => {
    const list = roots.filter((r) => states.includes(r.state))
    return (
      list.length > 0 && (
        <section key={name} aria-label={name}>
          <h3 className="px-2 pb-1 text-xs text-muted-foreground">{name}</h3>
          <ul className="space-y-px">
            {list.map((r) => (
              <Moving key={r.id}>
                <RunRow line={r} all={lines} />
              </Moving>
            ))}
          </ul>
        </section>
      )
    )
  })
}

function WorkflowRow({ card }: { card: WorkflowCard }) {
  const { id = "", name = "", steps = [] } = card.preview ?? {}
  return (
    <li className="group/row relative">
      <Item page={{ name: "workflow", id }} className="pr-9">
        <span className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
          <WorkflowIcon className="size-3.5" />
        </span>
        <span className="min-w-0 flex-1 truncate">{name}</span>
        <span
          title={card.subtitle}
          className="text-xs text-muted-foreground tabular-nums transition-opacity group-focus-within/row:opacity-0 group-hover/row:opacity-0"
        >
          {steps.length}
        </span>
      </Item>
      <Actions>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Run ${name}`}
          title="Run it"
          className="absolute top-1/2 right-1.5 -translate-y-1/2 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"
          onClick={() => {
            chooseWorkflow(id)
            uncover()
          }}
        >
          <Play />
        </Button>
      </Actions>
    </li>
  )
}

const Nothing = ({ children }: { children: ReactNode }) => (
  <p className="px-2 py-1 text-xs text-muted-foreground">{children}</p>
)

/** What a search finds: the server knows how to compare names. */
function useFound(text: string, changes: unknown) {
  const [found, setFound] = useState<SearchResponse>()
  useEffect(() => {
    if (!text.trim()) return
    const page = new AbortController()
    session.search({ text }, { signal: page.signal }).then(setFound, () => {
      // Another letter was typed, or the link is cut and the page says so.
    })
    return () => page.abort()
  }, [text, changes])
  return text.trim() ? found : undefined
}

/** One list at a time, with a search. */
function Browser({ section }: { section: Section }) {
  const now = useDeferredValue(useSession((s) => s.now))
  const [text, setText] = useState("")
  const found = useFound(text, section === "runs" ? now?.runs : now?.workflows)
  const lines = (now?.runs ?? []).filter(
    (r) => !found || found.runs.includes(r.id)
  )
  const cards = (now?.workflows ?? []).filter(
    (w) => !found || found.workflows.includes(w.preview?.id ?? "")
  )
  const empty = section === "runs" ? !lines.length : !cards.length
  return (
    <>
      <label className="mx-2.5 mb-2 flex h-8 items-center gap-2 rounded-lg bg-sidebar-accent/60 px-2.5 text-muted-foreground focus-within:ring-2 focus-within:ring-ring">
        <Search className="size-3.5" />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label={`Search ${section}`}
          placeholder={`Search ${section}`}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
        />
      </label>
      <div className="min-h-0 flex-1 [scrollbar-width:thin] space-y-3 overflow-y-auto px-2.5 pb-2">
        {empty && now && (
          <Nothing>
            {found ? "Nothing with that name" : "Nothing here yet"}
          </Nothing>
        )}
        {section === "runs" ? (
          <RunList lines={lines} />
        ) : (
          <ul className="space-y-px">
            {cards.map((card) => (
              <Moving key={card.preview?.id}>
                <WorkflowRow card={card} />
              </Moving>
            ))}
          </ul>
        )}
      </div>
    </>
  )
}

function ThemeButton() {
  const dark = useDark()
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={dark ? "Light theme" : "Dark theme"}
      title={dark ? "Light theme" : "Dark theme"}
      className="text-muted-foreground"
      onClick={() => arrange({ theme: dark ? Theme.LIGHT : Theme.DARK })}
    >
      {dark ? <Sun /> : <Moon />}
    </Button>
  )
}

function NotificationsButton() {
  const on = useArrangement()?.notifications ?? false
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-pressed={on}
      aria-label="Notify me when a run waits"
      title={
        on
          ? "Notifications are on when this page is not in front"
          : "Notify me when a run waits and this page is not in front"
      }
      className="text-muted-foreground aria-pressed:text-foreground"
      onClick={() => void turnNotifications(!on)}
    >
      {on ? <BellRing /> : <Bell />}
    </Button>
  )
}

const sections = {
  runs: { label: "Runs", icon: History },
  workflows: { label: "Workflows", icon: WorkflowIcon },
}
const RAIL = 52

export function Sidebar() {
  const folded = useSidebarFolded()
  const size = useWidth("sidebar", 264, 220)
  const folder = useSession((s) => s.now?.folder)
  const waiting = useSession(
    (s) => s.now?.runs.filter((r) => r.state === RunState.WAITING).length ?? 0
  )
  const page = usePage((s) => s.page.name)
  const [section, setSection] = useState<Section>(
    page === "workflow" || page === "workflows" ? "workflows" : "runs"
  )
  const home = to({ name: "home" })
  return (
    <div className="relative flex shrink-0 max-lg:absolute max-lg:inset-y-0 max-lg:left-0 max-lg:z-40 has-[[role=separator]:active]:[&>div]:transition-none">
      <nav
        aria-label="Sections"
        className={cn(
          "flex w-13 shrink-0 flex-col items-center gap-1 border-r bg-sidebar py-3.5",
          folded && "max-lg:hidden"
        )}
      >
        <a
          href={home.href}
          aria-label="Home"
          title="Home"
          aria-current={page === "home" ? "page" : undefined}
          onClick={(e) => {
            home.onClick(e)
            uncover()
          }}
          className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-work text-background">
            <WorkflowIcon className="size-4" />
          </span>
        </a>
        <Button
          size="icon"
          variant="secondary"
          aria-label="New run"
          title="New run"
          className="mt-3 mb-2"
          onClick={() => {
            go({ name: "home" })
            uncover()
            // Already there: only the field is missing.
            document.getElementById("request")?.focus()
          }}
        >
          <Plus />
        </Button>
        {(["runs", "workflows"] as const).map((s) => {
          const { label, icon: Icon } = sections[s]
          const on = !folded && section === s
          return (
            <button
              key={s}
              aria-label={
                s === "runs" && waiting > 0
                  ? `${label}, ${waiting} waiting for you`
                  : label
              }
              title={label}
              aria-pressed={on}
              onClick={() => {
                setSection(s)
                if (folded || on) foldSidebar(!folded)
              }}
              className="relative grid size-9 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-sidebar-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-sidebar-accent aria-pressed:text-foreground"
            >
              <Icon className="size-4.5" />
              {s === "runs" && waiting > 0 && (
                <span
                  key={waiting}
                  className="live-count absolute top-0.5 right-0.5 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-you px-0.5 text-[10px] font-semibold text-black tabular-nums ring-2 ring-sidebar"
                >
                  {waiting}
                </span>
              )}
            </button>
          )
        })}
        <span className="flex-1" />
        <NotificationsButton />
        <ThemeButton />
      </nav>
      <div
        inert={folded}
        style={{ width: folded ? 0 : size.width }}
        className="overflow-hidden transition-[width] duration-350 ease-[cubic-bezier(0.16,1,0.3,1)] max-lg:shadow-2xl"
      >
        <nav
          style={{ width: size.width }}
          className={cn(
            "flex h-full flex-col border-r bg-sidebar transition-[opacity,translate,visibility] duration-350 ease-[cubic-bezier(0.16,1,0.3,1)]",
            folded && "invisible -translate-x-10 opacity-0"
          )}
          aria-label="Runs and workflows"
        >
          <div className="flex h-14 shrink-0 items-center justify-between px-3.5">
            <div className="min-w-0">
              <p className="truncate text-sm leading-5 font-semibold tracking-tight">
                {folder}
              </p>
              <h2 className="text-xs leading-4 text-muted-foreground">
                {sections[section].label}
              </h2>
            </div>
            {section === "workflows" && (
              <div className="flex text-muted-foreground">
                <Button asChild variant="ghost" size="icon-sm">
                  <a
                    {...to({ name: "workflows" })}
                    aria-label="All workflows"
                    title="All workflows"
                  >
                    <LayoutGrid />
                  </a>
                </Button>
                <Actions>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="New workflow"
                    title="New workflow"
                    onClick={createWorkflow}
                  >
                    <Plus />
                  </Button>
                </Actions>
              </div>
            )}
          </div>
          <Browser key={section} section={section} />
        </nav>
      </div>
      {!folded && (
        <Resizer
          label="Width of the sidebar"
          edge="right"
          size={size}
          offset={RAIL}
        />
      )}
    </div>
  )
}
