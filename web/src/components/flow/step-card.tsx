import { Handle, Position, type NodeProps } from "@xyflow/react"
import {
  Check,
  FileText,
  Hand,
  MessageCircleQuestion,
  Terminal,
  TriangleAlert,
} from "lucide-react"
import { memo } from "react"
import { StepState } from "@/gen/factory/v1/run_service_pb"
import {
  CommandRule,
  Doubt,
  type ClaudeStep,
  type Step,
} from "@/gen/factory/v1/workflow_pb"
import { useSession } from "@/lib/session"
import { lookOf } from "@/lib/steps"
import { cn } from "@/lib/utils"
import { DocumentChip } from "../document-card"
import { Counts, Live } from "./activity"
import { sameData, type StepNode } from "./graph"
import { Preview } from "./preview"

export const stateText: Partial<Record<StepState, string>> = {
  [StepState.TO_DO]: "To do",
  [StepState.WORKING]: "Claude is working",
  [StepState.WAITING]: "Waiting for you",
  [StepState.DONE]: "Done",
  [StepState.NOT_TAKEN]: "Not taken",
  [StepState.PAUSED]: "Paused",
}

export const stateStyle = (state: StepState | undefined) =>
  cn(
    state === StepState.WORKING && "node-work border-work/40",
    state === StepState.WAITING && "node-you border-you",
    state === StepState.PAUSED && "border-muted-foreground",
    state === StepState.DONE && "border-done/50",
    state === StepState.NOT_TAKEN && "opacity-45"
  )

const doubts: Record<Doubt, string> = {
  [Doubt.UNSPECIFIED]: "Not sure? Asks you",
  [Doubt.ALWAYS_ASK]: "Always asks you",
  [Doubt.CLOSEST]: "Never asks, picks the closest",
}

/** The workflow that a step starts, drawn small. */
function Target({ id }: { id: string }) {
  const card = useSession((s) =>
    s.now?.workflows.find((w) => w.preview?.id === id)
  )
  return (
    <div className="mx-3 mb-3 flex h-20 items-center gap-3 rounded-lg bg-canvas px-2 text-xs">
      {card?.preview && card.drawing ? (
        <>
          <span className="h-16 w-20 shrink-0">
            <Preview workflow={card.preview} drawing={card.drawing} />
          </span>
          <span className="min-w-0">
            <span className="block truncate font-medium">
              {card.preview.name}
            </span>
            <span className="block truncate text-muted-foreground">
              {card.subtitle}
            </span>
          </span>
        </>
      ) : (
        <span className="px-1 text-muted-foreground">No workflow chosen</span>
      )}
    </div>
  )
}

const VISIBLE_COMMANDS = 3

/** What a step does, in a few lines. */
function Summary({ kind, uses }: { kind: Step["kind"]; uses?: ClaudeStep }) {
  switch (kind.case) {
    case "claude": {
      const { instructions, document } = kind.value
      const { noQuestions, commands } = uses ?? kind.value
      const asks = commands === CommandRule.UNSPECIFIED
      return (
        <div className="space-y-2 px-3 pb-3 text-xs leading-4 text-muted-foreground">
          <p className="line-clamp-2">
            {instructions || "Tell Claude what to do here"}
          </p>
          <p className="flex gap-3">
            {!noQuestions && (
              <span className="flex items-center gap-1 whitespace-nowrap">
                <MessageCircleQuestion className="size-3.5" />
                May ask
              </span>
            )}
            {asks && (
              <span className="flex min-w-0 items-center gap-1 whitespace-nowrap">
                <Terminal className="size-3.5 shrink-0" />
                <span className="truncate">Asks before commands</span>
              </span>
            )}
            {document && (
              <span className="flex min-w-0 items-center gap-1">
                <FileText className="size-3.5 shrink-0" />
                <span className="truncate">{document.split("/").at(-1)}</span>
              </span>
            )}
          </p>
        </div>
      )
    }
    case "check": {
      const { commands } = kind.value
      const more = commands.length > VISIBLE_COMMANDS
      return (
        <ul className="mx-3 mb-2.5 space-y-1 text-xs">
          {commands.length === 0 && (
            <li className="py-1 text-muted-foreground">No command yet</li>
          )}
          {commands
            .slice(0, more ? VISIBLE_COMMANDS - 1 : VISIBLE_COMMANDS)
            .map((c) => (
              <li
                key={c.id}
                className="flex h-6 items-center gap-2 rounded-md bg-muted px-2"
              >
                <span className="min-w-0 flex-1 truncate font-mono">
                  {c.run || "empty"}
                </span>
                {c.mayFail && (
                  <span className="text-muted-foreground">may fail</span>
                )}
              </li>
            ))}
          {more && (
            <li className="flex h-6 items-center px-2 text-muted-foreground">
              and {commands.length - VISIBLE_COMMANDS + 1} more
            </li>
          )}
        </ul>
      )
    }
    case "intersection":
      return (
        <p className="flex items-center gap-1.5 px-3 pb-2.5 text-xs text-muted-foreground">
          <Hand
            className={cn(
              "size-3.5",
              kind.value.doubt !== Doubt.CLOSEST && "text-you"
            )}
          />
          {doubts[kind.value.doubt]}
        </p>
      )
    case "runWorkflow":
      return <Target id={kind.value.workflowId} />
    default:
      return null
  }
}

export const StepCard = memo(function StepCard({
  data,
  selected,
  isConnectable,
}: NodeProps<StepNode>) {
  const { step, card, state, asked, actions = [], live, problems = [] } = data
  const { icon: Icon, label, tint } = lookOf(step)
  const small = step.kind.case === "start" || step.kind.case === "end"
  const several = card.outputs.length > 1
  const waits = state === StepState.WAITING
  return (
    <div
      style={{ width: card.box?.width, height: card.box?.height }}
      className={cn(
        "card-node relative flex flex-col rounded-xl border bg-card text-card-foreground shadow-[0_1px_2px_rgb(0_0_0/.12),0_8px_24px_-12px_rgb(0_0_0/.35)] transition-[border-color,opacity,box-shadow] duration-200",
        state === undefined && "hover:border-muted-foreground/50",
        selected && "border-work! ring-3 ring-work/25",
        stateStyle(state)
      )}
    >
      {step.kind.case !== "start" && (
        <Handle
          type="target"
          id="in"
          position={Position.Top}
          isConnectable={isConnectable}
          role="img"
          aria-label={`Lead to ${step.name}`}
        />
      )}
      {data.document && data.run && (
        <div className="nodrag nopan absolute bottom-[calc(100%-10px)] left-[calc(50%+14px)] z-10">
          <DocumentChip run={data.run} document={data.document} />
        </div>
      )}
      {live && <Live actions={actions} />}
      <div
        className={cn(
          "flex items-center gap-2.5",
          small ? "h-12 px-2.5" : "px-3 py-2.5"
        )}
      >
        <span
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-lg transition-colors duration-200",
            small && "size-7",
            waits ? "bg-you text-black" : tint
          )}
        >
          {waits ? <Hand className="size-4" /> : <Icon className="size-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm leading-5 font-medium">
            {step.name || "Untitled"}
          </span>
          {(!small || waits) && (
            <span
              className={cn(
                "block truncate text-xs leading-4 text-muted-foreground",
                waits && "text-you",
                state === StepState.WORKING && "text-work"
              )}
            >
              {waits && asked ? asked : state ? stateText[state] : label}
            </span>
          )}
        </span>
        {state === StepState.DONE && (
          <Check
            className="live-count size-4 shrink-0 text-done"
            aria-label="Done"
          />
        )}
        {problems.length > 0 && (
          <span
            title={problems.join("\n")}
            className="animate-in text-you duration-200 fade-in"
          >
            <TriangleAlert
              className="size-4"
              aria-label={problems.join(". ")}
            />
          </span>
        )}
      </div>
      <Summary kind={step.kind} uses={data.uses} />
      {/* Seen from afar, only the name matters. */}
      <span className="far-name" aria-hidden>
        {step.name || "Untitled"}
      </span>
      {actions.length > 0 && (
        <span className="mt-auto flex h-9 w-full shrink-0 items-center border-t px-3">
          <Counts actions={actions} />
        </span>
      )}
      {several ? (
        <ul className="mt-auto grid auto-cols-fr grid-flow-col divide-x border-t">
          {card.outputs.map((o) => (
            <li
              key={o.id}
              className="relative grid h-11 min-w-0 place-items-center px-2 text-center text-xs leading-4 font-medium"
            >
              <span className="line-clamp-2">{o.name || "Unnamed path"}</span>
              <Handle
                type="source"
                id={o.id}
                position={Position.Bottom}
                isConnectable={isConnectable}
                role="img"
                aria-label={`${step.name}, ${o.name}`}
              />
            </li>
          ))}
        </ul>
      ) : (
        card.outputs.map((o) => (
          <Handle
            key={o.id}
            type="source"
            id={o.id}
            position={Position.Bottom}
            isConnectable={isConnectable}
            role="img"
            aria-label={`Next of ${step.name}`}
          />
        ))
      )}
    </div>
  )
}, sameData)
