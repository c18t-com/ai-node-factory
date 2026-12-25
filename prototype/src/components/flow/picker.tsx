import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import type { Kind } from "@/lib/workflow"
import { addable, kinds } from "./kinds"

/** Asks which step to create, right where the link was dropped. */
export function Picker({
  x,
  y,
  onPick,
  onClose,
}: {
  x: number
  y: number
  onPick: (kind: Kind) => void
  onClose: () => void
}) {
  const left = Math.min(x, window.innerWidth - 316)
  const top = Math.min(y, window.innerHeight - 380)
  return (
    <div
      className="fixed inset-0 z-50"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div
        className="absolute w-75 animate-in overflow-hidden rounded-xl border bg-popover shadow-2xl duration-150 zoom-in-95 fade-in"
        style={{ left, top }}
      >
        <Command>
          <CommandInput autoFocus placeholder="Add a step" />
          <CommandList className="max-h-none">
            <CommandEmpty>No step with that name</CommandEmpty>
            <CommandGroup>
              {addable.map((k) => {
                const { icon: Icon, label, about, tint } = kinds[k]
                return (
                  <CommandItem
                    key={k}
                    value={`${label} ${about}`}
                    onSelect={() => onPick(k)}
                    className="gap-3 py-2"
                  >
                    <span
                      className={`grid size-8 shrink-0 place-items-center rounded-lg ${tint}`}
                    >
                      <Icon className="size-4 text-current" />
                    </span>
                    <span>
                      <span className="block font-medium">{label}</span>
                      <span className="block text-xs text-muted-foreground">
                        {about}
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
