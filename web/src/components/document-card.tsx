import {
  AppWindow,
  ArrowRight,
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
import type { Document } from "@/gen/factory/v1/run_pb"
import { go, to } from "@/lib/address"
import { formatOf, nameOf } from "@/lib/files"

const icons = {
  markdown: FileText,
  html: AppWindow,
  image: Image,
  text: FileText,
}

export function DocumentIcon({ path }: { path: string }) {
  const Icon = icons[formatOf(path)]
  return <Icon className="size-4 shrink-0" />
}

const state = (d: Document) =>
  d.gone
    ? "Deleted from the project"
    : d.versions.length > 1
      ? `Version ${d.versions.length}`
      : "For you to read"

/** A file put forward in the conversation. */
export function DocumentCard({
  run,
  document: d,
}: {
  run: string
  document: Document
}) {
  return (
    <a
      {...to({ name: "run", id: run, file: d.path })}
      className="group flex w-full animate-in items-center gap-2.5 rounded-lg border border-work/50 bg-work/10 p-2 text-left transition-colors duration-300 outline-none fade-in hover:bg-work/15 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="grid size-8 place-items-center rounded-md bg-work text-background">
        <DocumentIcon path={d.path} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] leading-4.5 font-medium">
          {nameOf(d.path)}
        </span>
        <span className="block text-xs leading-4 text-muted-foreground">
          {state(d)}
        </span>
      </span>
      <ArrowRight className="mr-1 size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </a>
  )
}

/** The same file, beside the step that wrote it. */
export function DocumentChip({
  run,
  document: d,
}: {
  run: string
  document: Document
}) {
  return (
    <button
      title={state(d)}
      onClick={(e) => {
        e.stopPropagation()
        go({ name: "run", id: run, file: d.path })
      }}
      className="live-pop flex h-7 max-w-44 cursor-pointer items-center gap-1.5 rounded-lg border border-work bg-work px-2 text-xs font-medium whitespace-nowrap text-background shadow-md outline-none hover:bg-work/90 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <DocumentIcon path={d.path} />
      <span className="truncate">{nameOf(d.path)}</span>
    </button>
  )
}

/** Every file of the run, always at hand in the top bar. */
export function Files({
  run,
  documents,
}: {
  run: string
  documents: Document[]
}) {
  if (documents.length === 0) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">
          <Stack />
          Files
          <span className="text-xs text-muted-foreground tabular-nums">
            {documents.length}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-96 w-72">
        {documents.toReversed().map((d) => (
          <DropdownMenuItem
            key={d.path}
            className="gap-2.5"
            onSelect={() => go({ name: "run", id: run, file: d.path })}
          >
            <DocumentIcon path={d.path} />
            <span className="min-w-0 flex-1">
              <span className="block truncate">{nameOf(d.path)}</span>
              <span className="block text-xs text-muted-foreground">
                {state(d)}
              </span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
