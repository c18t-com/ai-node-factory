import { useDeferredValue, useEffect } from "react"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { LinkState } from "@/components/frame"
import { Home } from "@/components/home"
import { Moving } from "@/components/motion"
import { RunScreen } from "@/components/run-screen"
import { Sidebar } from "@/components/sidebar"
import { useTheme } from "@/components/theme"
import { WorkflowScreen } from "@/components/workflow-screen"
import { Workflows } from "@/components/workflows"
import { usePage, type Page } from "@/lib/address"
import {
  uncover,
  useSession,
  useSidebarFolded,
  watchSession,
} from "@/lib/session"
import { cn } from "@/lib/utils"

function Screen({ page }: { page: Page }) {
  switch (page.name) {
    case "home":
      return <Home />
    case "workflows":
      return <Workflows />
    case "workflow":
      return <WorkflowScreen key={page.id} id={page.id} />
    case "run":
      return <RunScreen key={page.id} id={page.id} />
  }
}

/** On a small screen the sidebar covers the page: a click beside it closes it. */
function Veil() {
  const folded = useSidebarFolded()
  return (
    <div
      className={cn(
        "absolute inset-0 z-30 bg-black/50 transition-opacity duration-300 lg:hidden",
        folded && "pointer-events-none opacity-0"
      )}
      onClick={() => uncover()}
    />
  )
}

export function App() {
  useEffect(watchSession, [])
  useTheme()
  const title = useSession((s) => s.now?.title)
  const page = usePage((s) => s.page)
  // The sidebar answers the click at once, the screen follows when it is ready.
  const shown = useDeferredValue(page)
  return (
    <TooltipProvider>
      <title>{title ?? "AI Node Factory"}</title>
      <div className="relative flex h-svh overflow-hidden">
        <Sidebar />
        <Veil />
        <div
          aria-busy={shown !== page}
          className={cn(
            "flex min-w-0 flex-1 flex-col transition-opacity duration-150",
            shown !== page && "opacity-50"
          )}
        >
          <LinkState />
          <Moving key={"id" in shown ? shown.id : shown.name}>
            <div className="flex min-h-0 flex-1 flex-col">
              <Screen page={shown} />
            </div>
          </Moving>
        </div>
      </div>
      <Toaster position="bottom-center" />
    </TooltipProvider>
  )
}
