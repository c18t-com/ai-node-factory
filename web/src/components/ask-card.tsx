import { ArrowRight, Check, Hand } from "lucide-react"
import { Fragment, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Choice, type Ask, type Document } from "@/gen/factory/v1/run_pb"
import { Shown } from "@/gen/factory/v1/workflow_pb"
import { runs, send } from "@/lib/server"
import { plural } from "@/lib/steps"
import { DocumentCard } from "./document-card"
import { Actions } from "./frame"
import { InlineWords, Words } from "./prose"

const main = "bg-you text-black hover:bg-you/85"

function Option({
  title,
  hint,
  onPick,
}: {
  title: ReactNode
  hint?: string
  onPick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onPick}
      className="group flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left transition-colors outline-none hover:bg-you/10 focus-visible:bg-you/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-50"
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

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 px-3 pb-2.5 text-xs leading-4.5">
      {rows.map(([name, value]) => (
        <Fragment key={name}>
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="wrap-anywhere whitespace-pre-wrap">{value}</dd>
        </Fragment>
      ))}
    </dl>
  )
}

export const Code = ({ children }: { children: string }) => (
  <pre className="mx-3 mb-2.5 max-h-60 [scrollbar-width:thin] overflow-auto rounded-md bg-canvas px-2.5 py-1.5 font-mono text-xs wrap-anywhere whitespace-pre-wrap">
    {children}
  </pre>
)

const Choices = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap gap-1.5 border-t p-2">{children}</div>
)

type Reply = (answer: {
  choice?: Choice
  text?: string
  path?: string
  ticked?: number
}) => void

/** Title, details and choices of each kind of request. */
function useParts(ask: Ask, reply: Reply, documents: ReactNode) {
  const [ticked, setTicked] = useState<number[]>([])
  const { kind } = ask
  switch (kind.case) {
    case "question":
      return {
        title: <Words text={kind.value.text} />,
        body: kind.value.answers.length > 0 && (
          <div className="divide-y border-t">
            {kind.value.answers.map((text) => (
              <Option
                key={text}
                title={<InlineWords text={text} />}
                onPick={() => reply({ text })}
              />
            ))}
          </div>
        ),
      }
    case "command":
      return {
        title: "Claude wants to run a command",
        body: (
          <>
            <Code>{kind.value.command}</Code>
            <Facts rows={[["Why", <Words text={kind.value.why} />]]} />
            <Choices>
              <Button
                size="sm"
                className={main}
                onClick={() => reply({ choice: Choice.ALLOW })}
              >
                Allow once
              </Button>
              <Button
                size="sm"
                variant="ghost"
                title="In this step of this run"
                onClick={() => reply({ choice: Choice.ALWAYS_ALLOW })}
              >
                Always allow
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="ml-auto"
                onClick={() => reply({ choice: Choice.REFUSE })}
              >
                Refuse
              </Button>
            </Choices>
          </>
        ),
      }
    case "hesitation":
      return {
        title: kind.value.again ? "Choose another path" : "Which path?",
        about: kind.value.again ? (
          "Files changed since this choice stay as they are."
        ) : (
          <Words text={kind.value.why} />
        ),
        body: (
          <div className="divide-y border-t">
            {kind.value.paths.map((p) => (
              <Option
                key={p.id}
                title={p.name}
                hint={p.condition}
                onPick={() => reply({ choice: Choice.PATH, path: p.id })}
              />
            ))}
          </div>
        ),
      }
    case "approval": {
      const { message, checklist, summary, files, preview, shows } = kind.value
      const facts: Record<Shown, [string, ReactNode] | undefined> = {
        [Shown.UNSPECIFIED]: undefined,
        [Shown.SUMMARY]: [
          "Summary",
          <Words text={summary || "Nothing to say"} />,
        ],
        [Shown.FILES]: ["Files", files.join("\n") || "No file was changed"],
        [Shown.PREVIEW]: [
          "Preview",
          preview ? (
            <a
              href={preview}
              target="_blank"
              rel="noreferrer"
              className="text-work underline underline-offset-3"
            >
              {preview}
            </a>
          ) : (
            "Claude gave no link"
          ),
        ],
      }
      return {
        title: <Words text={message || "Do you approve?"} />,
        body: (
          <>
            {documents}
            <Facts rows={shows.flatMap((s) => [facts[s] ?? []] as never)} />
            {checklist.map((point, i) => (
              <label
                key={point}
                className="flex items-center gap-2.5 px-3 py-1 text-[13px] last-of-type:pb-2.5"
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
                {point}
              </label>
            ))}
            <Choices>
              <Button
                size="sm"
                className={main}
                disabled={ticked.length < checklist.length}
                onClick={() =>
                  reply({ choice: Choice.APPROVE, ticked: ticked.length })
                }
              >
                <Check />
                Approve
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => reply({ text: "" })}
              >
                Request changes
              </Button>
            </Choices>
          </>
        ),
      }
    }
    case "stuck":
      return {
        title: kind.value.title,
        about: `Tried ${plural(kind.value.attempts, "time")}. Write some advice below to try again.`,
        body: (
          <>
            <Code>{kind.value.whatFailed}</Code>
            <Choices>
              <Button
                size="sm"
                variant="outline"
                onClick={() => reply({ choice: Choice.GO_ON })}
              >
                Go on anyway
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="ml-auto"
                onClick={() => reply({ choice: Choice.END })}
              >
                End the run
              </Button>
            </Choices>
          </>
        ),
      }
    case "loop":
      return {
        title: `This step was reached ${plural(kind.value.times, "time")}`,
        about: "Claude may be going round in circles.",
        body: (
          <Choices>
            <Button
              size="sm"
              variant="outline"
              onClick={() => reply({ choice: Choice.GO_ON })}
            >
              Go on
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => reply({ choice: Choice.END })}
            >
              End the run
            </Button>
          </Choices>
        ),
      }
    default:
      return { title: "Claude needs you" }
  }
}

export function AskCard({
  run,
  ask,
  documents,
}: {
  run: string
  ask: Ask
  documents: Document[]
}) {
  const reply: Reply = (answer) =>
    void send(runs.answerRun({ id: run, answer: { ask: ask.id, ...answer } }))
  const { title, about, body } = useParts(
    ask,
    reply,
    documents.length > 0 && (
      <div className="space-y-1.5 px-3 pb-2.5">
        {documents.map((d) => (
          <DocumentCard key={d.path} run={run} document={d} />
        ))}
      </div>
    )
  )
  return (
    <section
      id="request-to-answer"
      aria-label="Claude needs you"
      tabIndex={-1}
      className="animate-in overflow-hidden rounded-lg border border-you/45 bg-card duration-300 ease-out outline-none fade-in slide-in-from-bottom-2 focus-visible:ring-2 focus-visible:ring-you"
    >
      <div className="flex gap-2.5 px-3 py-2.5">
        <Hand className="mt-0.5 size-4 shrink-0 text-you" />
        <div className="min-w-0">
          <div
            role="heading"
            aria-level={3}
            className="text-[13px] leading-5 font-medium wrap-anywhere"
          >
            {title}
          </div>
          {about && (
            <div className="text-xs leading-4.5 wrap-anywhere text-muted-foreground">
              {about}
            </div>
          )}
        </div>
      </div>
      <Actions>{body}</Actions>
    </section>
  )
}

/** Leads to the request that waits, ready to be answered. */
export function showRequest() {
  const card = document.getElementById("request-to-answer")
  card?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  const first = card?.querySelector<HTMLElement>("button, input, a")
  ;(first ?? card)?.focus({ preventScroll: true })
}
