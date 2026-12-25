import {
  ArrowRight,
  AppWindow,
  FileText,
  Files as Stack,
  Image,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { formatOf, isNew, type Doc } from "@/lib/docs"
import { useStore } from "@/lib/store"
import { cn } from "@/lib/utils"

const icons = {
  markdown: FileText,
  html: AppWindow,
  image: Image,
  text: FileText,
}
const nameOf = (path: string) => path.split("/").at(-1)

export function DocIcon({ path }: { path: string }) {
  const Icon = icons[formatOf(path)]
  return <Icon className="size-4 shrink-0" />
}

const state = (d: Doc) =>
  !isNew(d)
    ? "Read"
    : d.seen > 0
      ? "Changed since you read it"
      : "For you to read"

/** A file put forward in the conversation: stands out until it is read. */
export function DocCard({ doc }: { doc: Doc }) {
  const open = useStore((s) => s.openDoc)
  const fresh = isNew(doc)
  return (
    <button
      onClick={() => open(doc.path)}
      className={cn(
        "group flex w-full cursor-pointer items-center gap-2.5 rounded-lg border p-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        fresh
          ? "border-work/50 bg-work/10 hover:bg-work/15"
          : "bg-card hover:bg-accent"
      )}
    >
      <span
        className={cn(
          "grid size-8 place-items-center rounded-md",
          fresh ? "bg-work text-background" : "bg-muted text-muted-foreground"
        )}
      >
        <DocIcon path={doc.path} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] leading-4.5 font-medium">
          {nameOf(doc.path)}
        </span>
        <span
          className={cn(
            "block text-xs leading-4 text-muted-foreground",
            fresh && "text-work"
          )}
        >
          {state(doc)}
        </span>
      </span>
      <ArrowRight className="mr-1 size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </button>
  )
}

/** The same file, beside the step that wrote it. */
export function DocChip({ doc }: { doc: Doc }) {
  const open = useStore((s) => s.openDoc)
  const fresh = isNew(doc)
  return (
    <button
      title={state(doc)}
      onClick={(e) => {
        e.stopPropagation()
        open(doc.path)
      }}
      className={cn(
        "live-pop flex h-7 max-w-44 cursor-pointer items-center gap-1.5 rounded-lg border px-2 text-xs font-medium whitespace-nowrap shadow-md outline-none focus-visible:ring-2 focus-visible:ring-ring",
        fresh
          ? "border-work bg-work text-background hover:bg-work/90"
          : "bg-popover hover:bg-accent"
      )}
    >
      <DocIcon path={doc.path} />
      <span className="truncate">{nameOf(doc.path)}</span>
    </button>
  )
}

/** Every file of the run, always at hand in the top bar. */
export function Files({ docs }: { docs: Doc[] }) {
  const open = useStore((s) => s.openDoc)
  if (docs.length === 0) return null
  const fresh = docs.filter(isNew).length
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">
          <Stack />
          Files
          <span
            className={cn(
              "rounded-full px-1.5 text-xs tabular-nums",
              fresh ? "bg-work text-background" : "text-muted-foreground"
            )}
            aria-label={fresh ? `${fresh} to read` : `${docs.length} files`}
          >
            {fresh || docs.length}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-96 w-72">
        {[...docs].reverse().map((d) => (
          <DropdownMenuItem
            key={d.path}
            className="gap-2.5"
            onSelect={() => open(d.path)}
          >
            <DocIcon path={d.path} />
            <span className="min-w-0 flex-1">
              <span className="block truncate">{nameOf(d.path)}</span>
              <span className="block text-xs text-muted-foreground">
                {state(d)}
              </span>
            </span>
            {isNew(d) && <span className="size-2 rounded-full bg-work" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
