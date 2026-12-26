import { timestampDate, type Timestamp } from "@bufbuild/protobuf/wkt"
import {
  ArrowDown,
  ArrowRight,
  Check,
  CheckCheck,
  ChevronRight,
  Split,
  Terminal,
  X,
} from "lucide-react"
import { useEffect, useId, useRef, useState, type RefObject } from "react"
import { Button } from "@/components/ui/button"
import {
  Choice,
  From,
  type AnsweredCommand as Command,
  type Ask,
  type Entry,
  type Run,
  type Visit,
} from "@/gen/factory/v1/run_pb"
import type { WatchRunResponse } from "@/gen/factory/v1/run_service_pb"
import { RunState } from "@/gen/factory/v1/session_service_pb"
import { to } from "@/lib/address"
import { runs, send } from "@/lib/server"
import { useSession, type Width } from "@/lib/session"
import { lookOf } from "@/lib/steps"
import { cn } from "@/lib/utils"
import { AskCard, Code } from "./ask-card"
import { Composer } from "./composer"
import { DocumentCard } from "./document-card"
import { Counts, doingText } from "./flow/activity"
import { Actions } from "./frame"
import { InlineWords, Words } from "./prose"
import { Resizer } from "./resizer"
import { StateDot } from "./run-state"

const clock = new Intl.DateTimeFormat(undefined, { timeStyle: "short" })

const Time = ({ at }: { at?: Timestamp }) =>
  at && (
    <time
      dateTime={timestampDate(at).toISOString()}
      className="shrink-0 text-[11px] text-muted-foreground tabular-nums"
    >
      {clock.format(timestampDate(at))}
    </time>
  )

/** What the developer said. `received` tells whether Claude has it, for a message it did not ask for. */
export const Mine = ({
  text,
  received,
}: {
  text: string
  received?: boolean
}) => (
  <div className="ml-auto flex w-fit max-w-[85%] animate-in flex-col items-end gap-0.5 duration-300 fade-in slide-in-from-bottom-1">
    <p className="rounded-xl rounded-br-sm bg-secondary px-3 py-1.5 text-[13px] leading-5 wrap-anywhere whitespace-pre-wrap">
      {text}
    </p>
    {received !== undefined && (
      <span
        key={String(received)}
        className="live-count flex items-center gap-1 text-[11px] text-muted-foreground"
      >
        {received ? (
          <CheckCheck className="size-3" />
        ) : (
          <Check className="size-3" />
        )}
        {received ? "Received" : "Sent"}
      </span>
    )}
  </div>
)

const answers: Partial<Record<Choice, string>> = {
  [Choice.ALLOW]: "Allowed once",
  [Choice.ALWAYS_ALLOW]: "Always allowed",
  [Choice.REFUSE]: "Refused",
}

/** A request for a command, once answered: one line that opens on the exact command. */
function AnsweredCommand({
  why,
  command: { command, choice },
}: {
  why: string
  command: Command
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const accepted = choice === Choice.ALLOW || choice === Choice.ALWAYS_ALLOW
  return (
    <div className="animate-in duration-300 fade-in">
      <button
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="-ml-1.5 flex w-[calc(100%+0.375rem)] cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-[13px] leading-5 text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRight
          className={cn(
            "size-3 shrink-0 transition-transform duration-200",
            open && "rotate-90"
          )}
        />
        <Terminal className="size-3 shrink-0 text-check" />
        <span className={cn("min-w-0 flex-1", !open && "truncate")}>
          <InlineWords text={why} />
        </span>
        <span
          className={cn(
            "flex shrink-0 items-center gap-1 text-xs",
            !accepted && "text-you"
          )}
        >
          {accepted ? (
            <Check className="size-3 text-done" />
          ) : (
            <X className="size-3" />
          )}
          {answers[choice] ?? "Not run"}
        </span>
      </button>
      <div
        id={id}
        className={cn(
          "grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out",
          open ? "grid-rows-[1fr]" : "invisible grid-rows-[0fr] opacity-0"
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <Code>{command}</Code>
        </div>
      </div>
    </div>
  )
}

function Said({
  entry,
  onReconsider,
}: {
  entry: Entry
  onReconsider?: () => void
}) {
  if (entry.from === From.DEVELOPER)
    return (
      <div className="py-1">
        <Mine text={entry.text} received={entry.received} />
      </div>
    )
  if (entry.command)
    return <AnsweredCommand why={entry.text} command={entry.command} />
  if (entry.from === From.SYSTEM)
    return (
      <p className="animate-in text-[13px] leading-5 wrap-anywhere whitespace-pre-wrap text-muted-foreground duration-300 fade-in">
        {entry.text}
      </p>
    )
  return (
    <>
      <Words
        text={entry.text}
        className="animate-in text-[13px] leading-5 duration-300 fade-in"
      />
      {onReconsider && (
        <Actions>
          <button
            className="flex cursor-pointer items-center gap-1.5 rounded text-xs text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:text-foreground focus-visible:underline disabled:opacity-50"
            onClick={onReconsider}
          >
            <Split className="size-3" />
            Choose another path
          </button>
        </Actions>
      )}
    </>
  )
}

function Badge({
  visit,
  run,
  live,
}: {
  visit: Visit
  run: Run
  live: boolean
}) {
  const step = run.workflow?.steps.find((s) => s.id === visit.step)
  const { icon: Icon, tint } = lookOf(step)
  return (
    <span
      className={cn(
        "relative grid size-5.5 shrink-0 place-items-center rounded-md",
        tint
      )}
    >
      {live && (
        <span className="absolute inset-0 animate-ping rounded-md bg-current opacity-20" />
      )}
      <Icon className="size-3" />
    </span>
  )
}

/** The run that the current step waits for. */
function Child({ id }: { id: string }) {
  const line = useSession((s) => s.now?.runs.find((r) => r.id === id))
  if (!line) return null
  return (
    <a
      {...to({ name: "run", id })}
      className={cn(
        "flex w-full animate-in items-center gap-2.5 rounded-lg border bg-card px-3 py-2 text-left transition-colors duration-300 outline-none fade-in hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
        line.state === RunState.WAITING && "border-you/45"
      )}
    >
      <StateDot state={line.state} />
      <span className="min-w-0 flex-1 truncate text-[13px]">
        {line.workflow}
        <span className="ml-2 text-xs text-muted-foreground">
          {line.status}
        </span>
      </span>
      <ArrowRight className="size-3.5 text-muted-foreground" />
    </a>
  )
}

const InTerminal = ({ about }: { about: string }) => (
  <section
    id="request-to-answer"
    aria-label="Claude needs you"
    tabIndex={-1}
    className="animate-in rounded-lg border border-you/45 bg-card px-3 py-2.5 duration-300 fade-in slide-in-from-bottom-2"
  >
    <h3 className="flex items-center gap-2.5 text-[13px] font-medium">
      <Terminal className="size-4 text-you" />
      Answer in the terminal
    </h3>
    <p className="pl-6.5 text-xs leading-4.5 wrap-anywhere text-muted-foreground">
      Claude Code asks you to confirm: {about}
    </p>
  </section>
)

const hints: Record<NonNullable<Ask["kind"]["case"]>, string> = {
  question: "Or answer in your own words",
  command: "Or say what to do instead",
  hesitation: "Or explain, and Claude chooses again",
  approval: "Or say what to change",
  stuck: "Tell Claude what to try",
  loop: "Or tell Claude what to change",
}

function VisitView({
  view,
  run,
  visit,
  last,
}: {
  view: WatchRunResponse
  run: Run
  visit: Visit
  last: boolean
}) {
  const live = last && !run.endedAt
  const step = run.workflow?.steps.find((s) => s.id === visit.step)
  const ask = live ? run.asks.at(0) : undefined
  const documents = run.documents.filter((d) => d.step === visit.step)
  const latest = run.visits.findLast((v) => v.step === visit.step) === visit
  return (
    <li className="relative pb-4 pl-8 last:pb-0">
      {!last && (
        <span className="absolute top-6.5 bottom-1 left-[10.5px] w-px bg-border" />
      )}
      <span className="absolute top-0 left-0">
        <Badge
          visit={visit}
          run={run}
          live={live && view.state === RunState.WORKING}
        />
      </span>
      <div className="flex h-5.5 items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate text-[13px] font-medium">
          {step?.name}
        </h3>
        <Counts actions={visit.actions} />
        <Time at={visit.startedAt} />
      </div>
      <div className="space-y-1">
        {visit.entries.map((entry) => (
          <Said
            key={entry.id}
            entry={entry}
            onReconsider={
              entry.choice && view.ours && !run.endedAt && !ask
                ? () =>
                    void send(
                      runs.reconsiderRun({ id: run.id, visit: visit.id })
                    )
                : undefined
            }
          />
        ))}
        {latest && ask?.kind.case !== "approval" && documents.length > 0 && (
          <div className="space-y-1.5 py-1">
            {documents.map((d) => (
              <DocumentCard key={d.path} run={run.id} document={d} />
            ))}
          </div>
        )}
        {live && (
          <div className="space-y-2 pt-0.5">
            {ask && (
              <AskCard
                key={ask.id}
                run={run.id}
                ask={ask}
                documents={ask.kind.case === "approval" ? run.documents : []}
              />
            )}
            {!ask && view.inTerminal && <InTerminal about={view.inTerminal} />}
            {visit.child && <Child id={visit.child} />}
            {!ask && !visit.child && !view.inTerminal && (
              <p
                key={view.doing?.id}
                className={cn(
                  "live-count truncate text-[13px] leading-5",
                  view.state === RunState.WORKING
                    ? "text-work"
                    : "text-muted-foreground"
                )}
              >
                {view.state === RunState.WORKING
                  ? doingText(view.doing)
                  : view.state === RunState.QUEUED
                    ? "Waits for its turn"
                    : "Paused"}
              </p>
            )}
          </div>
        )}
      </div>
    </li>
  )
}

/** Keeps the end in view, unless the developer has scrolled up. */
function useEnd(box: RefObject<HTMLDivElement | null>, changes: unknown) {
  const [away, setAway] = useState(false)
  const [news, setNews] = useState(false)
  const [seen, setSeen] = useState(changes)
  if (seen !== changes) {
    setSeen(changes)
    if (away) setNews(true)
  }
  useEffect(() => {
    if (!away) box.current?.scrollTo({ top: box.current.scrollHeight })
  }, [box, changes, away])
  return {
    news: news && away,
    toEnd: () =>
      box.current?.scrollTo({
        top: box.current.scrollHeight,
        behavior: "smooth",
      }),
    onScroll: () => {
      const {
        scrollHeight = 0,
        scrollTop = 0,
        clientHeight = 0,
      } = box.current ?? {}
      const isAway = scrollHeight - scrollTop - clientHeight > 40
      setAway(isAway)
      if (!isAway) setNews(false)
    },
  }
}

export function Conversation({
  view,
  run,
  size,
}: {
  view: WatchRunResponse
  run: Run
  size: Width
}) {
  const box = useRef<HTMLDivElement>(null)
  const end = useEnd(box, run.visits)
  const ask = run.asks.at(0)
  return (
    <section
      className="relative flex min-h-0 min-w-0 flex-col border-r bg-background max-lg:border-r-0 max-lg:border-b"
      aria-label="Conversation"
    >
      <Resizer
        label="Width of the conversation"
        edge="right"
        size={size}
        className="max-lg:hidden"
      />
      <div
        ref={box}
        onScroll={end.onScroll}
        className="flex-1 [scrollbar-width:thin] space-y-4 overflow-y-auto p-4"
        role="log"
        aria-label="What was said"
        tabIndex={0}
      >
        <Mine text={run.request} />
        <ol>
          {run.visits.map((visit, i) => (
            <VisitView
              key={visit.id}
              view={view}
              run={run}
              visit={visit}
              last={i === run.visits.length - 1}
            />
          ))}
        </ol>
        {run.report && (
          <section
            aria-label="Report"
            className="animate-in rounded-lg border border-done/50 bg-done/10 p-3 text-[13px] leading-5 duration-300 fade-in"
          >
            <Words text={run.report} />
          </section>
        )}
        {run.stopped && (
          <p className="text-[13px] text-muted-foreground">
            You ended this run.
          </p>
        )}
      </div>
      {end.news && (
        <Button
          size="sm"
          variant="secondary"
          className="absolute bottom-16 left-1/2 -translate-x-1/2 animate-in shadow-lg duration-200 fade-in slide-in-from-bottom-2"
          onClick={end.toEnd}
        >
          <ArrowDown />
          Something new below
        </Button>
      )}
      {view.ours && !run.endedAt && (
        <Composer
          label="Message to Claude"
          placeholder={
            ask?.kind.case ? hints[ask.kind.case] : "Tell Claude something"
          }
          onSend={(text) => send(runs.tellRun({ id: run.id, text }))}
        />
      )}
    </section>
  )
}
