import { ChevronLeft, ChevronRight, X } from "lucide-react"
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from "react"
import Markdown, { type ExtraProps } from "react-markdown"
import remarkGfm from "remark-gfm"
import { Button } from "@/components/ui/button"
import { changedLines, formatOf, type Doc } from "@/lib/docs"
import type { Run } from "@/lib/run"
import { useStore } from "@/lib/store"
import { DocIcon } from "./doc-card"
import { AskCard, Composer, Mine, TalkResizer } from "./talk"

/** Renders Markdown, with what is new since the previous version highlighted. */
function Prose({ text, before }: { text: string; before?: string }) {
  const components = useMemo(() => {
    const fresh =
      before === undefined ? new Set<number>() : changedLines(before, text)
    const mark = (Tag: "p" | "li" | "h1" | "h2" | "h3" | "tr") =>
      function Marked({ node, ...props }: ComponentProps<"p"> & ExtraProps) {
        const line = node?.position?.start.line
        const Any = Tag as "p"
        return (
          <Any {...props} data-new={(line && fresh.has(line)) || undefined} />
        )
      }
    return {
      p: mark("p"),
      li: mark("li"),
      h1: mark("h1"),
      h2: mark("h2"),
      h3: mark("h3"),
      tr: mark("tr"),
      a: ({ href, children }: ComponentProps<"a">) => (
        <a href={href} target="_blank" rel="noreferrer">
          {children}
        </a>
      ),
    } as ComponentProps<typeof Markdown>["components"]
  }, [text, before])
  return (
    <div className="prose-doc px-6 py-8">
      <Markdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </Markdown>
    </div>
  )
}

function Content({
  path,
  text,
  before,
  source,
}: {
  path: string
  text: string
  before?: string
  source: boolean
}) {
  const format = formatOf(path)
  if (source || format === "text")
    return (
      <pre className="p-6 font-mono text-[13px] leading-5.5 wrap-anywhere whitespace-pre-wrap">
        {text}
      </pre>
    )
  if (format === "markdown") return <Prose text={text} before={before} />
  if (format === "html")
    // The page runs isolated: it can neither read this app nor its data.
    return (
      <iframe
        title={path}
        sandbox="allow-scripts"
        srcDoc={text}
        className="size-full bg-white"
      />
    )
  return (
    <img
      alt={path}
      src={`data:image/svg+xml,${encodeURIComponent(text)}`}
      className="mx-auto h-full max-w-full object-contain p-8"
    />
  )
}

function DocTalk({
  doc,
  run,
  onVersion,
}: {
  doc: Doc
  run: Run
  onVersion: (v: number) => void
}) {
  const { tellDoc, reply } = useStore.getState()
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    void end.current?.scrollIntoView({ block: "end" })
  }, [doc.talk.length, doc.thinking])
  const { ask } = run
  return (
    <section
      aria-label="About this file"
      className="flex min-h-0 flex-1 flex-col bg-background"
    >
      <div
        className="flex-1 [scrollbar-width:thin] space-y-2.5 overflow-y-auto p-4"
        aria-live="polite"
      >
        {doc.talk.length === 0 && (
          <p className="text-[13px] leading-5 text-muted-foreground">
            Ask a question about this file, or say what to change. Claude
            updates it here.
          </p>
        )}
        {doc.talk.map((m, i) =>
          m.from === "you" ? (
            <Mine key={i}>{m.text}</Mine>
          ) : (
            <p key={i} className="text-[13px] leading-5 text-muted-foreground">
              {m.text}{" "}
              {m.version && (
                <button
                  className="cursor-pointer rounded text-work underline-offset-4 outline-none hover:underline focus-visible:underline"
                  onClick={() => onVersion(m.version!)}
                >
                  See version {m.version}
                </button>
              )}
            </p>
          )
        )}
        {doc.thinking && (
          <p className="live-think text-[13px] leading-5 text-work">Thinking</p>
        )}
        <div ref={end} />
      </div>
      {ask?.kind === "approval" && ask.docs?.includes(doc.path) && (
        <div className="px-3 pb-3">
          <AskCard ask={ask} reply={(a) => reply(run.id, a)} />
        </div>
      )}
      <Composer
        placeholder="Ask or change something in this file"
        onSend={(text) => {
          tellDoc(doc.path, text)
          return true
        }}
      />
    </section>
  )
}

export function DocView({ doc, run }: { doc: Doc; run: Run }) {
  const openDoc = useStore((s) => s.openDoc)
  const [picked, setPicked] = useState<number>()
  const [source, setSource] = useState(false)
  const last = doc.versions.length
  const version = Math.min(picked ?? last, last)
  // A version that arrives while the file is open is seen at once.
  useEffect(() => {
    if (doc.seen < last) openDoc(doc.path)
  }, [doc.seen, last, doc.path, openDoc])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) openDoc()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [openDoc])
  const folder = doc.path.split("/").slice(0, -1).join("/")
  const file = (
    <article
      aria-label={doc.path}
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-background"
    >
      <header className="flex h-11 shrink-0 items-center gap-2 border-b px-3">
        <DocIcon path={doc.path} />
        <h2 className="truncate text-[13px] font-medium" title={doc.path}>
          {doc.path.split("/").at(-1)}
        </h2>
        <span className="truncate text-xs text-muted-foreground max-xl:hidden">
          {folder}
        </span>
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
          {formatOf(doc.path) !== "text" && (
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
            onClick={() => openDoc()}
          >
            <X />
          </Button>
        </div>
      </header>
      <div className="min-h-0 flex-1 [scrollbar-width:thin] overflow-y-auto">
        <Content
          path={doc.path}
          text={doc.versions[version - 1]}
          before={doc.versions[version - 2]}
          source={source}
        />
      </div>
    </article>
  )
  return (
    <div className="absolute inset-0 z-20 flex animate-in flex-row-reverse duration-300 ease-out fade-in max-lg:flex-col">
      {file}
      <div className="relative flex min-h-0 shrink-0 flex-col bg-background max-lg:h-2/5 max-lg:border-t lg:w-(--talk) lg:border-r">
        <TalkResizer />
        <Button
          variant="ghost"
          className="m-1.5 mb-0 self-start text-muted-foreground max-lg:hidden"
          onClick={() => openDoc()}
        >
          <ChevronLeft />
          Conversation
        </Button>
        <DocTalk
          doc={doc}
          run={run}
          onVersion={(v) => setPicked(v === last ? undefined : v)}
        />
      </div>
    </div>
  )
}
