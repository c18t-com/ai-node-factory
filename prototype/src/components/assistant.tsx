import { ArrowUpRight, Minus, Pencil, Plus, Undo2, X } from "lucide-react"
import { useEffect, useRef } from "react"
import { Button } from "@/components/ui/button"
import { suggestions, type Change, type Message } from "@/lib/assistant"
import { useStore } from "@/lib/store"
import { cn } from "@/lib/utils"
import type { FlowNode, Workflow } from "@/lib/workflow"
import { Composer, Mine, TalkResizer } from "./talk"

type Props = {
  workflow: Workflow
  /** the only step selected, which the message is then about */
  about?: FlowNode
  onShow: (id: string) => void
  onClose: () => void
}

const signs = {
  added: { icon: Plus, label: "Added", tint: "text-done" },
  changed: { icon: Pencil, label: "Changed", tint: "text-work" },
  removed: { icon: Minus, label: "Removed", tint: "text-muted-foreground" },
}

function Changes({
  list,
  nodes,
  onShow,
}: {
  list: Change[]
  nodes: FlowNode[]
  onShow: (id: string) => void
}) {
  return (
    <ul className="mt-1.5 overflow-hidden rounded-lg border">
      {list.map((c) => {
        const { icon: Icon, label, tint } = signs[c.kind]
        const there = nodes.some((n) => n.id === c.id)
        return (
          <li key={c.id + c.kind}>
            <button
              disabled={!there}
              onClick={() => onShow(c.id)}
              className="group flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[13px] leading-5 outline-none enabled:hover:bg-accent enabled:focus-visible:bg-accent"
            >
              <Icon className={cn("size-3.5 shrink-0", tint)} />
              <span className="sr-only">{label}</span>
              <span
                className={cn(
                  "min-w-0 flex-1 truncate",
                  !there && "text-muted-foreground line-through"
                )}
              >
                {c.name}
              </span>
              {there && (
                <ArrowUpRight className="size-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
              )}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function Said({
  message: { from, text, changes },
  last,
  workflow,
  onShow,
}: {
  message: Message
  last: boolean
} & Pick<Props, "workflow" | "onShow">) {
  const undoable = useStore((s) => !!s.assisted && s.past.at(-1) === s.assisted)
  const undo = useStore((s) => s.undo)
  if (from === "you") return <Mine>{text}</Mine>
  return (
    <div className="animate-in duration-300 fade-in slide-in-from-bottom-1">
      <p className="text-[13px] leading-5 wrap-anywhere">{text}</p>
      {!!changes?.length && (
        <Changes list={changes} nodes={workflow.nodes} onShow={onShow} />
      )}
      {last && undoable && !!changes?.length && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-1 -ml-2 text-muted-foreground"
          onClick={undo}
        >
          <Undo2 />
          Undo these changes
        </Button>
      )}
    </div>
  )
}

const Thinking = () => (
  <p role="status" className="animate-pulse text-[13px] leading-5 text-work">
    Working on the steps
  </p>
)

function Suggestions({ workflow }: { workflow: Workflow }) {
  const ask = useStore((s) => s.askChange)
  return (
    <ul className="flex flex-wrap gap-1.5">
      {suggestions(workflow).map((s) => (
        <li key={s}>
          <button
            onClick={() => ask(s)}
            className="rounded-lg border px-2.5 py-1.5 text-left text-xs leading-4.5 text-muted-foreground outline-none hover:border-muted-foreground/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {s}
          </button>
        </li>
      ))}
    </ul>
  )
}

function Write({ about }: { about?: FlowNode }) {
  const ask = useStore((s) => s.askChange)
  return (
    <>
      {about && (
        <p className="truncate px-4 pb-1.5 text-xs text-muted-foreground">
          About{" "}
          <span className="text-foreground">
            {about.data.name || "Untitled"}
          </span>
        </p>
      )}
      <Composer
        placeholder={
          about ? "Change this step, or add one after it" : "Describe a change"
        }
        onSend={(text) => ask(text, about?.id)}
      />
    </>
  )
}

/** Everything said about this workflow, and what to say next. */
function Discussion({ workflow, about, onShow }: Omit<Props, "onClose">) {
  const thinking = useStore((s) => s.asking === workflow.id)
  const chat = workflow.chat ?? []
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    void end.current?.scrollIntoView({ block: "end" })
  }, [chat.length, thinking])
  return (
    <>
      <div className="min-h-0 flex-1 [scrollbar-width:thin] space-y-4 overflow-y-auto p-4">
        {chat.length === 0 && (
          <div>
            <h2 className="text-base font-semibold text-balance">
              Describe how you want to work
            </h2>
            <p className="pt-1 text-[13px] leading-5 text-muted-foreground">
              Claude draws the steps on the canvas. You can edit them, and keep
              talking to improve them.
            </p>
          </div>
        )}
        {chat.map((m, i) => (
          <Said
            key={i}
            message={m}
            last={i === chat.length - 1}
            workflow={workflow}
            onShow={onShow}
          />
        ))}
        {thinking ? <Thinking /> : <Suggestions workflow={workflow} />}
        <div ref={end} />
      </div>
      <Write about={about} />
    </>
  )
}

function Head({ onClose }: { onClose: () => void }) {
  return (
    <header className="flex h-11 shrink-0 items-center justify-between border-b pr-2 pl-4">
      <h2 className="text-sm font-medium">Build with Claude</h2>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Close the conversation"
        onClick={onClose}
      >
        <X />
      </Button>
    </header>
  )
}

/** A column on the left, as during a run. It slides like the sidebar. */
export function Assistant({
  open,
  onClose,
  ...props
}: Props & { open: boolean }) {
  const talk = useStore((s) => s.talk)
  return (
    <div className="group/talk relative shrink-0 max-lg:absolute max-lg:inset-y-0 max-lg:left-0 max-lg:z-20">
      <div
        inert={!open}
        style={{ width: open ? talk : 0 }}
        className={cn(
          "h-full max-w-dvw overflow-clip transition-[width] duration-350 ease-[cubic-bezier(0.16,1,0.3,1)] group-has-[[role=separator]:active]/talk:transition-none",
          open && "max-lg:shadow-2xl"
        )}
      >
        <aside
          aria-label="Build with Claude"
          style={{ width: talk }}
          className={cn(
            "flex h-full max-w-dvw flex-col border-r bg-background transition-[opacity,translate] duration-350 ease-[cubic-bezier(0.16,1,0.3,1)]",
            !open && "-translate-x-10 opacity-0"
          )}
        >
          <Head onClose={onClose} />
          <Discussion {...props} />
        </aside>
      </div>
      {open && <TalkResizer />}
    </div>
  )
}
