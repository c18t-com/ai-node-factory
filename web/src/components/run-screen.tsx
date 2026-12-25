import { ArrowLeft, Pause, Play, Square, Trash2 } from "lucide-react"
import { useEffect, useState, type CSSProperties } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { WatchRunResponse } from "@/gen/factory/v1/run_service_pb"
import { RunState } from "@/gen/factory/v1/session_service_pb"
import { go, to, usePage } from "@/lib/address"
import { follow, isGone, runs, send } from "@/lib/server"
import { useWidth } from "@/lib/session"
import { Conversation } from "./conversation"
import { DocumentView } from "./document-view"
import { Files } from "./document-card"
import { Actions, Notice, TopBar } from "./frame"
import { Moving } from "./motion"
import { RunMap } from "./run-map"
import { StateDot } from "./run-state"
import { UNDO } from "./workflows"

type Folded = Record<string, boolean>

/** Groups folded in this page only. The browser keeps them when the page is loaded again. */
function useFolded() {
  const [folded, set] = useState<Folded>(
    () => (history.state as { folded?: Folded } | null)?.folded ?? {}
  )
  return {
    folded,
    fold: (next: Folded) => {
      history.replaceState({ folded: next }, "")
      set(next)
    },
  }
}

function useRun(id: string, folded: Folded) {
  const [view, setView] = useState<WatchRunResponse>()
  const [gone, setGone] = useState(false)
  useEffect(
    () =>
      follow(
        (options) => runs.watchRun({ id, folded }, options),
        setView,
        (why) => {
          setGone(isGone(why))
          return !isGone(why)
        }
      ),
    [id, folded]
  )
  return { view, gone }
}

async function deleteRun(id: string, title: string) {
  if (!(await send(runs.deleteRun({ id })))) return
  go({ name: "home" })
  toast(`"${title}" is deleted`, {
    duration: UNDO,
    action: {
      label: "Undo",
      onClick: () => void send(runs.restoreRun({ id })),
    },
  })
}

const going = [RunState.WORKING, RunState.WAITING, RunState.QUEUED]

function DeleteButton({
  id,
  title,
  state,
}: {
  id: string
  title: string
  state: RunState
}) {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Delete this run"
        title="Delete this run"
        onClick={() =>
          going.includes(state) ? setAsking(true) : void deleteRun(id, title)
        }
      >
        <Trash2 />
      </Button>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>End and delete this run?</DialogTitle>
            <DialogDescription>
              It is still in progress: deleting it ends it. Files of your
              project stay as they are.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAsking(false)}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setAsking(false)
                void deleteRun(id, title)
              }}
            >
              End and delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

const words: Record<RunState, string> = {
  [RunState.UNSPECIFIED]: "",
  [RunState.WAITING]: "waiting for you",
  [RunState.WORKING]: "in progress",
  [RunState.QUEUED]: "waiting for its turn",
  [RunState.PAUSED]: "paused",
  [RunState.FINISHED]: "finished",
  [RunState.STOPPED]: "stopped",
}

function Controls({ id, state }: { id: string; state: RunState }) {
  if (state === RunState.FINISHED || state === RunState.STOPPED) return null
  const resting = state === RunState.PAUSED || state === RunState.QUEUED
  return (
    <>
      <Button
        variant="outline"
        onClick={() =>
          void send<unknown>(
            resting ? runs.resumeRun({ id }) : runs.pauseRun({ id })
          )
        }
      >
        {resting ? <Play /> : <Pause />}
        {state === RunState.QUEUED ? "Start now" : resting ? "Resume" : "Pause"}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="End this run"
        title="End this run"
        onClick={() => void send(runs.endRun({ id }))}
      >
        <Square />
      </Button>
    </>
  )
}

export function RunScreen({ id }: { id: string }) {
  const { folded, fold } = useFolded()
  const { view, gone } = useRun(id, folded)
  const size = useWidth("conversation", 400, 300)
  const file = usePage((s) => (s.page.name === "run" ? s.page.file : undefined))
  if (gone)
    return (
      <>
        <TopBar>
          <h1 className="text-sm font-medium">Run</h1>
        </TopBar>
        <Notice>
          <p>This run no longer exists.</p>
          <Button asChild variant="outline">
            <a {...to({ name: "home" })}>Go to the home page</a>
          </Button>
        </Notice>
      </>
    )
  const run = view?.run
  if (!view || !run)
    return (
      <TopBar>
        <h1 className="sr-only">Run</h1>
      </TopBar>
    )
  const { state, title } = view
  const document = run.documents.find((d) => d.path === file)
  return (
    <>
      <TopBar>
        {view.parentTitle && (
          <Button asChild variant="ghost">
            <a {...to({ name: "run", id: run.parent })}>
              <ArrowLeft />
              <span className="max-w-40 truncate">{view.parentTitle}</span>
            </a>
          </Button>
        )}
        <StateDot state={state} />
        <h1 className="truncate text-sm font-medium">{title}</h1>
        <span className="truncate text-sm text-muted-foreground max-md:hidden">
          {run.workflow?.name}, {words[state]}
        </span>
        <div className="ml-auto flex gap-1">
          <Files run={id} documents={run.documents} />
          <Actions>
            <Controls id={id} state={state} />
            <DeleteButton id={id} title={title} state={state} />
          </Actions>
        </div>
      </TopBar>
      <main
        style={{ "--talk": `${size.width}px` } as CSSProperties}
        className="grid min-h-0 flex-1 grid-cols-[var(--talk)_minmax(0,1fr)] max-lg:grid-cols-1 max-lg:grid-rows-[minmax(0,1fr)_40vh]"
      >
        <Conversation view={view} run={run} size={size} />
        <div className="relative grid min-h-0 min-w-0">
          <RunMap view={view} run={run} folded={folded} onFold={fold} />
          {document && (
            <Moving>
              <DocumentView
                key={document.path}
                run={id}
                document={document}
                waits={view.asked}
                onRevise={
                  view.ours && !run.endedAt
                    ? (text) =>
                        send(
                          runs.reviseDocument({ id, path: document.path, text })
                        )
                    : undefined
                }
              />
            </Moving>
          )}
        </div>
      </main>
    </>
  )
}
