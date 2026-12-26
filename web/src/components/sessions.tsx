import { Bot, Power, SquareTerminal, UserCheck } from "lucide-react"
import { useState, type ReactNode } from "react"
import { flushSync } from "react-dom"
import { Button } from "@/components/ui/button"
import { RunState, type SessionLine } from "@/gen/factory/v1/session_service_pb"
import { send, session } from "@/lib/server"
import { cn } from "@/lib/utils"
import { entry, EntryText, StateIcon } from "./entry"
import { Actions } from "./frame"
import { Moving } from "./motion"

/** Keeps the list of the sessions open in the page of the next one. */
export const SESSIONS = "#sessions"

const icons: Partial<Record<RunState, typeof Bot>> = {
  [RunState.WAITING]: UserCheck,
  [RunState.WORKING]: Bot,
}

const groups = [
  { name: "Waiting for you", state: RunState.WAITING },
  { name: "In progress", state: RunState.WORKING },
  { name: "Ready", state: RunState.UNSPECIFIED },
]

const nameOf = (line: SessionLine) => `${line.name} ${line.worktree}`.trim()

const keep = ({ id }: SessionLine) => `keep-${id}`
const stop = ({ id }: SessionLine) => `stop-${id}`

async function open({ id }: SessionLine) {
  const opened = await send(session.openSession({ id }))
  if (opened) location.assign(opened.address + SESSIONS)
}

/** Takes its room, or gives it back, so that what is under it follows. */
const Unfold = ({ open, children }: { open: boolean; children: ReactNode }) => (
  <div
    inert={!open}
    aria-hidden={!open}
    className={cn(
      "grid transition-[grid-template-rows,opacity] duration-250 ease-out",
      open ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0"
    )}
  >
    <div className="min-h-0 overflow-hidden">{children}</div>
  </div>
)

function Row({ line, onStop }: { line: SessionLine; onStop: () => void }) {
  return (
    <div className="group/row relative">
      <button
        aria-current={line.here || undefined}
        onClick={() => {
          if (!line.here) void open(line)
        }}
        className={cn(entry, "cursor-pointer pr-9 ring-inset")}
      >
        <StateIcon
          state={line.state}
          icon={icons[line.state] ?? SquareTerminal}
        />
        <EntryText state={line.state} status={line.status}>
          {line.name}{" "}
          <span className="font-normal text-muted-foreground">
            {line.worktree}
          </span>
        </EntryText>
        {line.here && (
          <span className="-mr-7 text-xs text-muted-foreground transition-opacity group-focus-within/row:opacity-0 group-hover/row:opacity-0">
            This page
          </span>
        )}
      </button>
      <Button
        variant="ghost"
        size="icon-sm"
        id={stop(line)}
        aria-label={`Stop ${nameOf(line)}`}
        title="Stop it"
        className="absolute inset-y-0 right-1.5 my-auto opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"
        onClick={onStop}
      >
        <Power />
      </Button>
    </div>
  )
}

function Confirm({
  line,
  onClose,
}: {
  line: SessionLine
  onClose: () => void
}) {
  const [stopping, setStopping] = useState(false)
  return (
    <div
      role="alertdialog"
      aria-label={`Stop ${nameOf(line)}?`}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose()
      }}
      className="rounded-lg border bg-card p-2.5 text-xs leading-4.5"
    >
      <p className="text-[13px] font-medium">Stop {nameOf(line)}?</p>
      <p className="text-muted-foreground">
        {line.hasRun && "Its run will be paused. "}Claude stays open in its
        terminal.
      </p>
      <div className="mt-2 flex gap-1.5">
        <Button
          size="sm"
          disabled={stopping}
          onClick={async () => {
            setStopping(true)
            await send(session.stopSession({ id: line.id }))
            setStopping(false)
            onClose()
          }}
        >
          Stop
        </Button>
        <Button id={keep(line)} size="sm" variant="outline" onClick={onClose}>
          Keep it
        </Button>
      </div>
    </div>
  )
}

/** Every session of the machine with a page, to go from one to another. */
export function SessionList({ lines }: { lines: SessionLine[] }) {
  const [asked, setAsked] = useState<string>()
  /** Asks about a session, or no longer. The keyboard goes on from there. */
  const ask = (id: string | undefined, next: string) => {
    flushSync(() => setAsked(id))
    document.getElementById(next)?.focus()
  }
  return (
    <Actions>
      <div className="space-y-3">
        {groups.map(({ name, state }) => {
          const list = lines.filter((l) => l.state === state)
          return (
            list.length > 0 && (
              <section key={name} aria-label={name}>
                <h3 className="px-2 pb-1 text-xs text-muted-foreground">
                  {name}
                </h3>
                <ul className="space-y-px">
                  {list.map((line) => (
                    <Moving key={line.id}>
                      <li>
                        <Unfold open={asked !== line.id}>
                          <Row
                            line={line}
                            onStop={() => ask(line.id, keep(line))}
                          />
                        </Unfold>
                        <Unfold open={asked === line.id}>
                          <Confirm
                            line={line}
                            onClose={() => ask(undefined, stop(line))}
                          />
                        </Unfold>
                      </li>
                    </Moving>
                  ))}
                </ul>
              </section>
            )
          )
        })}
      </div>
    </Actions>
  )
}
