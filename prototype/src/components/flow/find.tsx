import { useReactFlow } from "@xyflow/react"
import { Search } from "lucide-react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import type { FlowNode } from "@/lib/workflow"
import { kinds } from "./kinds"

/** Jumps to a step by its name: the way around a workflow too large for the screen. */
export function Find({
  nodes,
  onPick,
}: {
  nodes: FlowNode[]
  onPick: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const flow = useReactFlow()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.metaKey || e.ctrlKey)) return
      e.preventDefault()
      setOpen(true)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
  return (
    <>
      <Button
        variant="outline"
        className="text-muted-foreground"
        onClick={() => setOpen(true)}
      >
        <Search />
        Find a step
        <kbd className="ml-1 font-sans text-xs opacity-70 max-md:hidden">
          ⌘K
        </kbd>
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen} title="Find a step">
        <Command>
          <CommandInput placeholder={`Search ${nodes.length} steps`} />
          <CommandList>
            <CommandEmpty>No step with that name</CommandEmpty>
            {nodes.map(({ id, data }) => {
              const { icon: Icon, label, tint } = kinds[data.kind]
              return (
                <CommandItem
                  key={id}
                  value={`${data.name} ${id}`}
                  className="gap-3"
                  onSelect={() => {
                    setOpen(false)
                    onPick(id)
                    // Two frames: its group unfolds and the settings open first.
                    requestAnimationFrame(() =>
                      requestAnimationFrame(
                        () =>
                          void flow.fitView({
                            nodes: [{ id }],
                            duration: 600,
                            maxZoom: 0.9,
                          })
                      )
                    )
                  }}
                >
                  <span
                    className={`grid size-7 place-items-center rounded-md ${tint}`}
                  >
                    <Icon className="size-4 text-current" />
                  </span>
                  <span className="flex-1 truncate">{data.name}</span>
                  <span className="text-xs text-muted-foreground">{label}</span>
                </CommandItem>
              )
            })}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  )
}

/** Tells the stylesheet when the steps are too small for their details to be read. */
export const markZoom = (_: unknown, { zoom }: { zoom: number }) => {
  document
    .querySelector(".react-flow")
    ?.toggleAttribute("data-far", zoom < 0.45)
}
