import { TooltipProvider } from "@/components/ui/tooltip"
import { tiles, type Tile } from "@/lib/steps"
import { cn } from "@/lib/utils"
import { About } from "./about"

export const DRAG = "application/x-step-kind"

/** The steps to drag onto the canvas, or to click. */
export const Palette = ({ onAdd }: { onAdd: (tile: Tile) => void }) => (
  <div
    className="w-52 rounded-xl border bg-card p-1.5 shadow-lg"
    role="toolbar"
    aria-label="Steps to add"
  >
    <p className="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">
      Drag onto the canvas
    </p>
    <TooltipProvider
      delayDuration={250}
      skipDelayDuration={600}
      disableHoverableContent
    >
      {(Object.keys(tiles) as Tile[]).map((tile) => {
        const { icon: Icon, label, tint } = tiles[tile]
        return (
          <About key={tile} kind={tile}>
            <button
              draggable
              onClick={() => onAdd(tile)}
              onDragStart={(e) => {
                e.dataTransfer.setData(DRAG, tile)
                e.dataTransfer.effectAllowed = "copy"
              }}
              className="flex w-full cursor-grab items-center gap-2.5 rounded-lg p-1.5 text-left text-sm transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing disabled:opacity-50"
            >
              <span
                className={cn(
                  "grid size-7 place-items-center rounded-md",
                  tint
                )}
              >
                <Icon className="size-4" />
              </span>
              {label}
            </button>
          </About>
        )
      })}
    </TooltipProvider>
  </div>
)
