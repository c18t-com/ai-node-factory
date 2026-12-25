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
import type { Step } from "@/gen/factory/v1/workflow_pb"
import { lookOf } from "@/lib/steps"
import { cn } from "@/lib/utils"

/** Goes to a step by its name: the way around a workflow too large for the screen. */
export function Find({
  steps,
  onPick,
}: {
  steps: Step[]
  onPick: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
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
        <kbd className="ml-1 font-sans text-xs max-md:hidden">⌘K</kbd>
      </Button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Find a step"
        description="Search the steps of this workflow by their name"
      >
        <Command>
          <CommandInput placeholder={`Search ${steps.length} steps`} />
          <CommandList>
            <CommandEmpty>No step with that name</CommandEmpty>
            {steps.map((step) => {
              const { icon: Icon, label, tint } = lookOf(step)
              return (
                <CommandItem
                  key={step.id}
                  value={`${step.name} ${step.id}`}
                  className="gap-3"
                  onSelect={() => {
                    setOpen(false)
                    onPick(step.id)
                  }}
                >
                  <span
                    className={cn(
                      "grid size-7 place-items-center rounded-md",
                      tint
                    )}
                  >
                    <Icon className="size-4 text-current" />
                  </span>
                  <span className="flex-1 truncate">{step.name}</span>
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

/** Tells the stylesheet when the cards are too small for their details to be read. */
export const markZoom = (_: unknown, { zoom }: { zoom: number }) => {
  document
    .querySelector(".react-flow")
    ?.toggleAttribute("data-far", zoom < 0.45)
}
