import { Play, Plus, Upload } from "lucide-react"
import { useRef } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { useStore } from "@/lib/store"
import { importJson } from "@/lib/workflow"
import { Preview } from "./flow/preview"
import { TopBar } from "./shell"

/** Every workflow at a glance: open one to edit it, or run it from home. */
export function Workflows() {
  const { workflows, go, addWorkflow } = useStore()
  const file = useRef<HTMLInputElement>(null)
  const load = async (f?: File) => {
    if (!f) return
    try {
      addWorkflow(importJson(await f.text()))
    } catch (e) {
      toast.error(
        e instanceof SyntaxError
          ? "This file is not valid JSON."
          : (e as Error).message
      )
    }
  }
  return (
    <>
      <TopBar>
        <h1 className="flex-1 text-sm font-medium">Workflows</h1>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            void load(e.target.files?.[0])
            e.target.value = ""
          }}
        />
        <Button variant="ghost" onClick={() => file.current?.click()}>
          <Upload />
          Import
        </Button>
        <Button variant="outline" onClick={() => addWorkflow()}>
          <Plus />
          New workflow
        </Button>
      </TopBar>
      <main className="flex-1 [scrollbar-width:thin] overflow-y-auto">
        <div className="mx-auto max-w-7xl px-6 py-10">
          {workflows.length === 0 && (
            <p className="rounded-2xl border border-dashed px-6 py-14 text-center text-sm text-muted-foreground">
              No workflow yet. Create one, or import a file someone shared with
              you.
            </p>
          )}
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {workflows.map((w) => (
              <li
                key={w.id}
                className="relative overflow-hidden rounded-xl border bg-card transition-colors hover:border-muted-foreground/50"
              >
                <button
                  className="block w-full text-left outline-none focus-visible:bg-accent"
                  onClick={() => go({ name: "edit", id: w.id })}
                >
                  <span className="block h-52 border-b bg-canvas p-3">
                    <Preview workflow={w} />
                  </span>
                  <span className="block p-4 pr-24">
                    <span className="block truncate text-sm font-medium">
                      {w.name || "Untitled"}
                    </span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {w.about || `${w.nodes.length} steps`}
                    </span>
                  </span>
                </button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="absolute right-4 bottom-5"
                  aria-label={`Run ${w.name || "Untitled"}`}
                  onClick={() => go({ name: "home", workflow: w.id })}
                >
                  <Play />
                  Run
                </Button>
              </li>
            ))}
          </ul>
        </div>
      </main>
    </>
  )
}
