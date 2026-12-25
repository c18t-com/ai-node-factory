import { useDeferredValue, useEffect, useMemo, useState } from "react"
import { Builder } from "@/components/builder"
import { Home } from "@/components/home"
import { RunView } from "@/components/run-view"
import { Sidebar } from "@/components/shell"
import { SidePanel } from "@/components/side-panel"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { folder, session, watchSessions } from "@/lib/session"
import { useStore } from "@/lib/store"
import { cn } from "@/lib/utils"
import { Workflows } from "@/components/workflows"

export default function App() {
  const { page, workflows, runs, beat } = useStore()
  const [open, setOpen] = useState(() => window.innerWidth >= 1024)
  const sidebar = useMemo(
    () => ({ open, toggle: () => setOpen((o) => !o) }),
    [open]
  )
  useEffect(() => {
    const t = setInterval(beat, 1100)
    return () => clearInterval(t)
  }, [beat])
  const waiting = runs.filter((r) => r.state === "you").length
  const [shared, setShared] = useState(false)
  useEffect(() => watchSessions(setShared), [])
  // Several sessions on one folder: the last run tells their tabs apart.
  const mark = shared
    ? (runs.find((r) => !r.parent)?.request ??
      `session ${session.slice(0, 8) || "demo"}`)
    : "AI Node Factory"
  useEffect(() => {
    document.title = `${waiting ? `(${waiting}) ` : ""}${folder} · ${mark}`
  }, [waiting, mark])

  // The sidebar answers the click at once, the page follows when it is ready.
  const shown = useDeferredValue(page)
  const workflow =
    shown.name === "edit" && workflows.find((w) => w.id === shown.id)
  const run = shown.name === "run" && runs.find((r) => r.id === shown.id)
  return (
    <TooltipProvider>
      <Sidebar value={sidebar}>
        <div className="relative flex h-svh overflow-hidden">
          <SidePanel />
          <div
            className={cn(
              "absolute inset-0 z-30 bg-black/50 transition-opacity duration-300 lg:hidden",
              !open && "pointer-events-none opacity-0"
            )}
            onClick={sidebar.toggle}
          />
          <div
            aria-busy={shown !== page}
            className={cn(
              "flex min-w-0 flex-1 flex-col transition-opacity",
              shown !== page && "opacity-50"
            )}
          >
            {workflow ? (
              <Builder workflow={workflow} />
            ) : run ? (
              <RunView key={run.id} run={run} />
            ) : shown.name === "workflows" ? (
              <Workflows />
            ) : (
              <Home
                workflow={shown.name === "home" ? shown.workflow : undefined}
              />
            )}
          </div>
        </div>
      </Sidebar>
      <Toaster position="bottom-center" />
    </TooltipProvider>
  )
}
