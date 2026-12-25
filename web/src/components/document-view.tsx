import { ChevronLeft, ChevronRight, Hand, X } from "lucide-react"
import { useEffect, useState, type ComponentProps } from "react"
import Markdown, { type Components, type ExtraProps } from "react-markdown"
import remarkGfm from "remark-gfm"
import { Button } from "@/components/ui/button"
import type { Document } from "@/gen/factory/v1/run_pb"
import type { ReadDocumentResponse } from "@/gen/factory/v1/run_service_pb"
import { go } from "@/lib/address"
import { formatOf, imageType, nameOf } from "@/lib/files"
import { runs, send } from "@/lib/server"
import { showRequest } from "./ask-card"
import { Composer } from "./composer"
import { DocumentIcon } from "./document-card"

type Block = "p" | "li" | "h1" | "h2" | "h3" | "h4" | "tr" | "pre"

/** Renders Markdown. HTML inside it is shown as text, never run. */
function Prose({ text, newLines }: { text: string; newLines: number[] }) {
  const fresh = new Set(newLines)
  const mark = (Tag: Block) =>
    function Marked({ node, ...props }: ComponentProps<Block> & ExtraProps) {
      const { start, end } = node?.position ?? {}
      const isNew =
        start && end
          ? Array.from(
              { length: end.line - start.line + 1 },
              (_, i) => start.line + i
            ).some((line) => fresh.has(line))
          : false
      const Any = Tag as "p"
      return (
        <Any
          {...(props as ComponentProps<"p">)}
          data-new={isNew || undefined}
        />
      )
    }
  const components: Components = {
    p: mark("p"),
    li: mark("li"),
    h1: mark("h1"),
    h2: mark("h2"),
    h3: mark("h3"),
    h4: mark("h4"),
    tr: mark("tr"),
    pre: mark("pre"),
    a: ({ href, children }) => (
      <a href={href} target="_blank" rel="noreferrer">
        {children}
      </a>
    ),
  }
  return (
    <div className="prose-doc px-6 py-8">
      <Markdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </Markdown>
    </div>
  )
}

function Lines({ text, newLines }: { text: string; newLines: number[] }) {
  const fresh = new Set(newLines)
  return (
    <pre className="p-6 font-mono text-[13px] leading-5.5 wrap-anywhere whitespace-pre-wrap">
      {text.split("\n").map((line, i) => (
        <span
          key={i}
          data-new={fresh.has(i + 1) || undefined}
          className="block min-h-5.5 data-new:bg-done/15"
        >
          {line}
        </span>
      ))}
    </pre>
  )
}

function Content({
  run,
  path,
  version,
  source,
  read,
}: {
  run: string
  path: string
  version: number
  source: boolean
  read: ReadDocumentResponse
}) {
  const format = formatOf(path)
  if (format === "image" && !source)
    return (
      <img
        alt={path}
        src={`data:${imageType(path)};base64,${btoa(Array.from(read.content, (b) => String.fromCharCode(b)).join(""))}`}
        className="mx-auto h-full max-w-full object-contain p-8"
      />
    )
  if (format === "html" && !source)
    // The page runs confined: it can reach neither this app nor the network.
    return (
      <iframe
        title={path}
        sandbox="allow-scripts"
        src={`/page-of-a-run?${new URLSearchParams({ run, path, version: String(version) })}`}
        className="size-full bg-white"
      />
    )
  const text = new TextDecoder().decode(read.content)
  return format === "markdown" && !source ? (
    <Prose text={text} newLines={read.newLines} />
  ) : (
    <Lines text={text} newLines={read.newLines} />
  )
}

/** Reads a version of a file, and shows it again only when it is another one. */
function useVersion(run: string, path: string, version: number) {
  const [read, setRead] = useState<{
    version: number
    file: ReadDocumentResponse
  }>()
  useEffect(() => {
    let left = false
    void send(runs.readDocument({ id: run, path, version })).then(
      (file) => file && !left && setRead({ version, file })
    )
    return () => {
      left = true
    }
  }, [run, path, version])
  return read
}

export function DocumentView({
  run,
  document: d,
  waits,
  onRevise,
}: {
  run: string
  document: Document
  /** What Claude asks the developer meanwhile. */
  waits: string
  onRevise?: (text: string) => Promise<unknown>
}) {
  const [picked, setPicked] = useState<number>()
  const [source, setSource] = useState(false)
  const last = d.versions.length
  const version = Math.min(picked ?? last, last)
  const read = useVersion(run, d.path, version)
  const close = () => go({ name: "run", id: run })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented)
        go({ name: "run", id: run })
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [run])
  return (
    <article
      aria-label={d.path}
      className="absolute inset-0 z-20 flex min-h-0 min-w-0 flex-col bg-background"
    >
      <header className="flex h-11 shrink-0 items-center gap-2 border-b px-3">
        <DocumentIcon path={d.path} />
        <h2 className="truncate text-[13px] font-medium" title={d.path}>
          {nameOf(d.path)}
        </h2>
        {d.gone && (
          <span className="truncate text-xs text-you">
            Deleted from the project
          </span>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {last > 1 && (
            <div className="flex items-center text-xs tabular-nums">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Previous version"
                disabled={version === 1}
                onClick={() => setPicked(version - 1)}
              >
                <ChevronLeft />
              </Button>
              Version {version} of {last}
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Next version"
                disabled={version === last}
                onClick={() =>
                  setPicked(version + 1 === last ? undefined : version + 1)
                }
              >
                <ChevronRight />
              </Button>
            </div>
          )}
          {formatOf(d.path) !== "text" && (
            <Button
              variant={source ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={source}
              onClick={() => setSource(!source)}
            >
              Source
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close the file"
            onClick={close}
          >
            <X />
          </Button>
        </div>
      </header>
      <div
        className="min-h-0 flex-1 [scrollbar-width:thin] overflow-y-auto"
        tabIndex={0}
        role="region"
        aria-label="Content of the file"
      >
        {read && (
          <div
            key={read.version}
            className="h-full animate-in duration-200 fade-in"
          >
            <Content
              run={run}
              path={d.path}
              version={read.version}
              source={source}
              read={read.file}
            />
          </div>
        )}
      </div>
      {waits && (
        <div className="absolute top-14 left-1/2 max-w-[80%] -translate-x-1/2 animate-in duration-300 fade-in slide-in-from-top-3">
          <Button
            className="node-you max-w-full border-you bg-you text-black shadow-xl hover:bg-you/85"
            onClick={showRequest}
          >
            <Hand />
            <span className="truncate">Claude waits for you: {waits}</span>
          </Button>
        </div>
      )}
      {onRevise && (
        <Composer
          label="Change to this file"
          placeholder="Say what to change in this file"
          onSend={onRevise}
        />
      )}
    </article>
  )
}
