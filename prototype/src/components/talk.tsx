import { ArrowRight, ArrowUp, Check, Hand, Split } from "lucide-react"
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  activity,
  current,
  summary,
  type Answer,
  type Ask,
  type Entry,
  type Run,
} from "@/lib/run"
import type { Doc } from "@/lib/docs"
import { TALK, useStore } from "@/lib/store"
import { cn } from "@/lib/utils"
import { judge, type Action, type Branch, type Kind } from "@/lib/workflow"
import { Counts } from "./flow/activity"
import { kinds } from "./flow/kinds"
import { DocCard } from "./doc-card"
import { Resizer } from "./resizer"
import { StatusDot } from "./shell"

/** Simulated content of an approval. */
const shown = {
  summary: [
    "Summary",
    "The change goes behind the existing form, nothing is removed.",
  ],
  files: ["Files", "src/checkout/total.ts, src/checkout/total.test.ts"],
  preview: ["Preview", "localhost:3000/checkout"],
}

function Option({
  title,
  hint,
  onPick,
}: {
  title: string
  hint?: string
  onPick: () => void
}) {
  return (
    <button
      onClick={onPick}
      className="group flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left outline-none hover:bg-you/10 focus-visible:bg-you/10"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] leading-5">{title}</span>
        {hint && (
          <span className="block text-xs text-muted-foreground">{hint}</span>
        )}
      </span>
      <ArrowRight className="size-3.5 -translate-x-1 text-you opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100" />
    </button>
  )
}

const main = "bg-you text-black hover:bg-you/85"

function Facts({ rows }: { rows: string[][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 px-3 pb-2.5 text-xs leading-4.5">
      {rows.map(([name, value]) => (
        <Fragment key={name}>
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="wrap-anywhere">{value}</dd>
        </Fragment>
      ))}
    </dl>
  )
}

export function AskCard({
  ask,
  docs = [],
  reply,
}: {
  ask: Ask
  docs?: Doc[]
  reply: (a: Answer) => void
}) {
  const [ticked, setTicked] = useState<number[]>([])
  const take = (b: Branch) => () =>
    reply({ text: `Take "${b.label}"`, branch: b.id })
  return (
    <section
      aria-label="Claude needs you"
      className="animate-in overflow-hidden rounded-lg border border-you/45 bg-card duration-300 ease-out fade-in slide-in-from-bottom-2"
    >
      <div className="flex gap-2.5 px-3 py-2.5">
        <Hand className="mt-0.5 size-4 shrink-0 text-you" />
        <div>
          <h3 className="text-[13px] leading-5 font-medium">{ask.title}</h3>
          {"body" in ask && (
            <p className="text-xs leading-4.5 text-muted-foreground">
              {ask.body}
            </p>
          )}
        </div>
      </div>
      {ask.kind === "path" && (
        <div className="divide-y border-t">
          {ask.options.map((b) => (
            <Option key={b.id} title={b.label} hint={b.when} onPick={take(b)} />
          ))}
          {ask.others.map((b) => (
            <Option
              key={b.id}
              title={b.label}
              hint="Less likely"
              onPick={take(b)}
            />
          ))}
        </div>
      )}
      {ask.kind === "question" && (
        <div className="divide-y border-t">
          {ask.options.map((o) => (
            <Option key={o} title={o} onPick={() => reply({ text: o })} />
          ))}
        </div>
      )}
      {ask.kind === "command" && (
        <>
          <pre className="mx-3 mb-2.5 overflow-x-auto rounded-md bg-canvas px-2.5 py-1.5 font-mono text-xs">
            {ask.command}
          </pre>
          <Facts
            rows={[
              ["Why", ask.why],
              ["Touches", ask.touches],
            ]}
          />
          <div className="flex flex-wrap gap-1.5 border-t p-2">
            <Button
              size="sm"
              className={main}
              onClick={() => reply({ text: "Allowed once" })}
            >
              Allow once
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                reply({ text: "Always allow this command here", always: true })
              }
            >
              Always allow
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => reply({ text: "Refused", refuse: true })}
            >
              Refuse
            </Button>
          </div>
        </>
      )}
      {ask.kind === "approval" && (
        <>
          {docs.length > 0 && (
            <div className="space-y-1.5 px-3 pb-2.5">
              {docs.map((d) => (
                <DocCard key={d.path} doc={d} />
              ))}
            </div>
          )}
          <Facts rows={ask.shows.map((s) => shown[s])} />
          {ask.checklist.map((c, i) => (
            <label
              key={i}
              className="flex cursor-pointer items-center gap-2.5 px-3 py-1 text-[13px] last-of-type:pb-2.5"
            >
              <input
                type="checkbox"
                className="size-3.5 accent-you"
                checked={ticked.includes(i)}
                onChange={(e) =>
                  setTicked(
                    e.target.checked
                      ? [...ticked, i]
                      : ticked.filter((t) => t !== i)
                  )
                }
              />
              {c}
            </label>
          ))}
          <div className="flex gap-1.5 border-t p-2">
            <Button
              size="sm"
              className={main}
              disabled={ticked.length < ask.checklist.length}
              onClick={() => reply({ text: "Approved", branch: "yes" })}
            >
              <Check />
              Approve
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                ask.needReason
                  ? toast(
                      "Write what to change in the message box, then send it."
                    )
                  : reply({ text: "Changes requested", branch: "no" })
              }
            >
              Request changes
            </Button>
          </div>
        </>
      )}
    </section>
  )
}

const hints: Record<Ask["kind"], string> = {
  question: "Or answer in your own words",
  command: "Or say what to do instead",
  path: "Or describe the change, Claude will match it",
  approval: "Or say what to change",
  stuck: "Tell Claude what to try",
}

/** One visit of a step, with everything said during it. */
type Visit = {
  name: string
  kind: Kind
  time?: string
  said: (Entry & { index: number })[]
  /** only on the last visit: what the step did, all visits together */
  actions: Action[]
  /** only on the last visit: files it wrote for the user */
  docs: Doc[]
  live: boolean
}

function visits(run: Run): Visit[] {
  const list: Visit[] = []
  const open = (name: string, time?: string) => {
    const node = run.workflow.nodes.find((n) => n.data.name === name)
    const before = list.findLast((v) => v.name === name)
    const actions = before
      ? before.actions
      : run.history.filter((a) => a.node === node?.id)
    const docs = run.docs?.filter((d) => d.node === node?.id) ?? []
    if (before) {
      before.actions = []
      before.docs = []
    }
    list.push({
      name,
      kind: node?.data.kind ?? "step",
      time,
      said: [],
      actions,
      docs,
      live: false,
    })
  }
  run.log.forEach((e, index) => {
    if (list.at(-1)?.name !== e.node) open(e.node, e.time)
    // The title of the step already says that it started.
    if (e.text !== "Started") list.at(-1)!.said.push({ ...e, index })
  })
  if (run.state !== "done") {
    const { name } = current(run).data
    if (list.at(-1)?.name !== name) open(name)
    list.at(-1)!.live = true
  }
  return list
}

type ThreadProps = {
  list: Visit[]
  /** What happens now: the question, the workflow it waits for, the current action. */
  live: ReactNode
  /** Shown under the last choice, to change it. */
  undo: (index: number) => ReactNode
}

export const Mine = ({ children }: { children: ReactNode }) => (
  <p className="ml-auto w-fit max-w-[85%] rounded-xl rounded-br-sm bg-secondary px-3 py-1.5 text-[13px] leading-5 wrap-anywhere">
    {children}
  </p>
)

function Badge({ kind, live }: { kind: Kind; live: boolean }) {
  const { icon: Icon, tint } = kinds[kind]
  return (
    <span
      className={cn(
        "relative grid size-5.5 shrink-0 place-items-center rounded-md",
        tint
      )}
    >
      {live && (
        <span className="absolute inset-0 animate-ping rounded-md bg-current opacity-20" />
      )}
      <Icon className="size-3" />
    </span>
  )
}

const Time = ({ children }: { children?: string }) => (
  <time className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
    {children}
  </time>
)

/** A thread: steps hang on one thin line, each with its icon. */
function Thread({ list, live, undo }: ThreadProps) {
  return (
    <ol>
      {list.map((v, i) => (
        <li key={i} className="relative pb-4 pl-8 last:pb-0">
          {i < list.length - 1 && (
            <span className="absolute top-6.5 bottom-1 left-[10.5px] w-px bg-border" />
          )}
          <span className="absolute top-0 left-0">
            <Badge kind={v.kind} live={v.live} />
          </span>
          <div className="flex h-5.5 items-center gap-2">
            <h3 className="min-w-0 flex-1 truncate text-[13px] font-medium">
              {v.name}
            </h3>
            <Counts actions={v.actions} />
            <Time>{v.time}</Time>
          </div>
          <div className="space-y-1">
            {v.said.map((e) => (
              <Fragment key={e.index}>
                {e.from === "you" ? (
                  <div className="py-1">
                    <Mine>{e.text}</Mine>
                  </div>
                ) : (
                  <p className="text-[13px] leading-5 text-muted-foreground">
                    {e.text}
                  </p>
                )}
                {undo(e.index)}
              </Fragment>
            ))}
            {v.docs.map((d) => (
              <DocCard key={d.path} doc={d} />
            ))}
            {v.live && live}
          </div>
        </li>
      ))}
    </ol>
  )
}

export function TalkResizer() {
  const talk = useStore((s) => s.talk)
  const { resizeTalk } = useStore.getState()
  return (
    <Resizer
      label="Width of the conversation"
      edge="right"
      value={talk}
      min={300}
      onResize={resizeTalk}
      onReset={() => resizeTalk(TALK)}
      className="max-lg:hidden"
    />
  )
}

/** The message box. Keeps the text when the message could not be used. */
export function Composer({
  placeholder,
  onSend,
}: {
  placeholder: string
  onSend: (text: string) => boolean
}) {
  const [text, setText] = useState("")
  const send = () => {
    if (text.trim() && onSend(text.trim())) setText("")
  }
  return (
    <form
      className="m-3 mt-0 flex items-end gap-1.5 rounded-lg border bg-card p-1.5 focus-within:border-ring"
      onSubmit={(e) => {
        e.preventDefault()
        send()
      }}
    >
      <textarea
        rows={1}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault()
            send()
          }
        }}
        aria-label="Message to Claude"
        placeholder={placeholder}
        className="field-sizing-content max-h-40 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-1 text-[13px] leading-5 outline-none placeholder:text-muted-foreground"
      />
      <Button
        size="icon-sm"
        type="submit"
        aria-label="Send"
        disabled={!text.trim()}
      >
        <ArrowUp />
      </Button>
    </form>
  )
}

export function Talk({ run }: { run: Run }) {
  const { reply, takeBack } = useStore.getState()
  const go = useStore((s) => s.go)
  const child = useStore((s) =>
    s.runs.find((r) => r.id === run.children?.[run.at])
  )
  const list = useMemo(() => visits(run), [run])
  const end = useRef<HTMLDivElement>(null)
  // Braces matter: scrollIntoView returns a promise in recent browsers, which React would take for a cleanup.
  useEffect(() => {
    void end.current?.scrollIntoView({ block: "end" })
  }, [run.log.length, run.ask])
  const { ask } = run
  const asked = run.docs?.filter(
    (d) => ask?.kind === "approval" && ask.docs?.includes(d.path)
  )
  const lastChoice = run.log.findLastIndex((e) => e.choice)
  const send = (said: string) => {
    const ask = run.ask
    if (ask?.kind === "path") {
      const v = judge(
        said,
        [...ask.options, ...ask.others].map((b) => ({
          ...b,
          when: `${b.label} ${b.when}`,
        }))
      )
      if (!v.sure) {
        toast("Still not sure which path this means. Pick one above.")
        return false
      }
      reply(run.id, { text: said, branch: v.branch.id })
    } else
      reply(run.id, {
        text: said,
        branch: ask?.kind === "approval" ? "no" : undefined,
        refuse: ask?.kind === "command",
      })
    return true
  }
  const live = (
    <div className="space-y-2 pt-0.5">
      {run.ask && (
        <AskCard
          key={run.log.length}
          ask={run.ask}
          docs={asked}
          reply={(a) => reply(run.id, a)}
        />
      )}
      {child && child.state !== "done" && (
        <button
          onClick={() => go({ name: "run", id: child.id })}
          className={cn(
            "flex w-full cursor-pointer items-center gap-2.5 rounded-lg border bg-card px-3 py-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
            child.state === "you" && "border-you/45"
          )}
        >
          <StatusDot run={child} />
          <span className="min-w-0 flex-1 truncate text-[13px]">
            {child.workflow.name}
            <span className="ml-2 text-xs text-muted-foreground">
              {summary(child)}
            </span>
          </span>
          <ArrowRight className="size-3.5 text-muted-foreground" />
        </button>
      )}
      {run.state === "work" && !child && (
        <p
          key={activity(run)}
          className={cn(
            "truncate text-[13px] leading-5 text-work",
            !run.paused && "live-count"
          )}
        >
          {run.paused ? "Paused" : activity(run)}
        </p>
      )}
    </div>
  )
  return (
    <section
      className="relative flex min-h-0 flex-col border-r bg-background max-lg:border-r-0 max-lg:border-b"
      aria-label="Conversation"
    >
      <TalkResizer />
      <div
        className="flex-1 [scrollbar-width:thin] space-y-4 overflow-y-auto p-4"
        aria-live="polite"
      >
        <Mine>{run.request}</Mine>
        <Thread
          list={list}
          live={live}
          undo={(index) =>
            index === lastChoice &&
            run.state !== "done" &&
            run.ask?.kind !== "path" && (
              <button
                className="flex cursor-pointer items-center gap-1.5 rounded text-xs text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:text-foreground focus-visible:underline"
                onClick={() => takeBack(run.id)}
              >
                <Split className="size-3" />
                Choose another path
              </button>
            )
          }
        />
        <div ref={end} />
      </div>
      {run.state !== "done" && (
        <Composer
          placeholder={run.ask ? hints[run.ask.kind] : "Tell Claude something"}
          onSend={send}
        />
      )}
    </section>
  )
}
