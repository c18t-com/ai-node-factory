import { PanelLeft } from "lucide-react"
import { createContext, useContext, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import type { Run } from "@/lib/run"
import { cn } from "@/lib/utils"

export const Sidebar = createContext<{ open: boolean; toggle: () => void }>({
  open: true,
  toggle: () => {},
})

export function StatusDot({ run }: { run: Run }) {
  const color = run.paused
    ? "bg-muted-foreground"
    : { work: "bg-work", you: "bg-you", done: "bg-done" }[run.state]
  return (
    <span className="relative flex size-2.5 shrink-0">
      {!run.paused && run.state !== "done" && (
        <span
          className={cn(
            "absolute inset-0 animate-ping rounded-full opacity-60",
            color
          )}
        />
      )}
      <span className={cn("relative size-2.5 rounded-full", color)} />
    </span>
  )
}

export function TopBar({ children }: { children: ReactNode }) {
  const { open, toggle } = useContext(Sidebar)
  return (
    <header className="flex h-14 shrink-0 items-center gap-2.5 border-b bg-background px-3">
      <Button
        variant="ghost"
        size="icon"
        aria-label={open ? "Hide sidebar" : "Show sidebar"}
        aria-expanded={open}
        onClick={toggle}
      >
        <PanelLeft />
      </Button>
      {children}
    </header>
  )
}
