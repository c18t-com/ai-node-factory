import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { tiles, type Tile } from "@/lib/steps"
import { cn } from "@/lib/utils"

export type StepTile = Exclude<Tile, "group">

const about: Record<StepTile, string> = {
  claude: "Claude does a piece of work",
  intersection: "Claude picks a path, or asks you when unsure",
  check: "A command passes or fails",
  approval: "Waits until you say yes",
  runWorkflow: "Starts another workflow",
  end: "The result",
}

/** Asks which step to create, right where the link was dropped. */
export function Picker({
  x,
  y,
  onPick,
  onClose,
}: {
  x: number
  y: number
  onPick: (kind: StepTile) => void
  onClose: () => void
}) {
  const left = Math.min(x, window.innerWidth - 316)
  const top = Math.max(8, Math.min(y, window.innerHeight - 380))
  return (
    <div
      className="fixed inset-0 z-50"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div
        role="dialog"
        aria-label="Step to add"
        className="absolute w-75 animate-in overflow-hidden rounded-xl border bg-popover shadow-2xl duration-150 zoom-in-95 fade-in"
        style={{ left, top }}
      >
        <Command>
          <CommandInput autoFocus placeholder="Add a step" />
          <CommandList className="max-h-none">
            <CommandEmpty>No step with that name</CommandEmpty>
            <CommandGroup>
              {(Object.keys(about) as StepTile[]).map((kind) => {
                const { icon: Icon, label, tint } = tiles[kind]
                return (
                  <CommandItem
                    key={kind}
                    value={`${label} ${about[kind]}`}
                    onSelect={() => onPick(kind)}
                    className="gap-3 py-2"
                  >
                    <span
                      className={cn(
                        "grid size-8 shrink-0 place-items-center rounded-lg",
                        tint
                      )}
                    >
                      <Icon className="size-4 text-current" />
                    </span>
                    <span>
                      <span className="block font-medium">{label}</span>
                      <span className="block text-xs text-muted-foreground">
                        {about[kind]}
                      </span>
                    </span>
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </div>
    </div>
  )
}
