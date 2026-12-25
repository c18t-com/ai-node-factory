import { Handle, Position, type NodeProps } from "@xyflow/react"
import { ChevronDown, ChevronRight, Folder, FolderOpen, X } from "lucide-react"
import { createContext, memo, useContext } from "react"
import { Button } from "@/components/ui/button"
import { StepState } from "@/gen/factory/v1/run_service_pb"
import { lookOf, plural } from "@/lib/steps"
import { cn } from "@/lib/utils"
import { Live } from "./activity"
import { sameData, type GroupNode } from "./graph"
import { stateStyle, stateText } from "./step-card"

export const GroupTools = createContext<{
  fold: (id: string, folded: boolean) => void
  /** The next three are only there while editing. */
  startNaming?: () => void
  rename?: (id: string, name: string) => void
  ungroup?: (id: string) => void
}>({ fold: () => {} })

function Name({ id, name }: { id: string; name: string }) {
  const { rename, startNaming } = useContext(GroupTools)
  if (!rename)
    return (
      <span className="block truncate text-sm leading-5 font-medium">
        {name || "Group"}
      </span>
    )
  return (
    <input
      aria-label="Group name"
      autoFocus={!name}
      value={name}
      placeholder="Name this group"
      onFocus={startNaming}
      onChange={(e) => rename(id, e.target.value)}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className="nodrag field-sizing-content h-6 max-w-full min-w-16 rounded bg-transparent px-1 text-sm font-medium outline-none placeholder:text-muted-foreground hover:bg-accent focus-visible:bg-accent"
    />
  )
}

const KINDS = 9

function Kinds({ steps, states }: Pick<GroupNode["data"], "steps" | "states">) {
  return (
    <div className="flex gap-1">
      {steps.slice(0, steps.length > KINDS ? KINDS - 1 : KINDS).map((s) => {
        const { icon: Icon, tint } = lookOf(s)
        const state = states?.[s.id]
        return (
          <span
            key={s.id}
            title={s.name}
            className={cn(
              "grid size-5 place-items-center rounded transition-colors duration-200",
              state === StepState.DONE ? "bg-done/15 text-done" : tint,
              (state === StepState.TO_DO || state === StepState.NOT_TAKEN) &&
                "opacity-45",
              state === StepState.WAITING && "bg-you text-background"
            )}
          >
            <Icon className="size-3" />
          </span>
        )
      })}
      {steps.length > KINDS && (
        <span className="grid h-5 place-items-center px-1 text-xs text-muted-foreground tabular-nums">
          +{steps.length - KINDS + 1}
        </span>
      )}
    </div>
  )
}

/** A group: a frame behind its steps, or a card once folded. */
export const GroupCard = memo(function GroupCard({
  data,
}: NodeProps<GroupNode>) {
  const { group, steps, over, state, asked, at, live, actions = [] } = data
  const { fold, ungroup } = useContext(GroupTools)
  const { id, name, folded } = group
  const count = plural(steps.length, "step")
  const toggle = (
    <Button
      variant="ghost"
      size="icon-sm"
      className="nodrag text-muted-foreground"
      aria-expanded={!folded}
      aria-label={`${folded ? "Unfold" : "Fold"} ${name || "group"}`}
      title={folded ? "Unfold" : "Fold"}
      onClick={() => fold(id, !folded)}
    >
      {folded ? <ChevronRight /> : <ChevronDown />}
    </Button>
  )
  const remove = ungroup && (
    <Button
      variant="ghost"
      size="icon-sm"
      className="nodrag ml-auto text-muted-foreground"
      aria-label={`Ungroup ${name || "group"}`}
      title="Ungroup, the steps stay"
      onClick={() => ungroup(id)}
    >
      <X />
    </Button>
  )
  if (!folded)
    return (
      <div
        role="group"
        aria-label={name || "Group"}
        className={cn(
          "size-full animate-in rounded-2xl border border-dashed border-muted-foreground/35 bg-muted-foreground/5 transition-colors duration-200 fade-in",
          over && "border-solid border-work bg-work/10"
        )}
        data-over={over || undefined}
      >
        <div className="group-head pointer-events-auto flex h-11 items-center gap-1 rounded-t-2xl px-2">
          {toggle}
          <FolderOpen className="mr-1 size-4 shrink-0 text-muted-foreground" />
          <Name id={id} name={name} />
          <span className="shrink-0 px-1 text-xs text-muted-foreground">
            {count}
          </span>
          {remove}
        </div>
        {steps.length === 0 && (
          <p className="px-4 pt-10 text-center text-sm text-muted-foreground">
            Drop steps here
          </p>
        )}
      </div>
    )
  const waits = state === StepState.WAITING
  const status = waits
    ? "Waiting for you"
    : state === StepState.WORKING
      ? at
      : state && state !== StepState.TO_DO
        ? stateText[state]
        : count
  return (
    <div className="size-full animate-in duration-200 fade-in">
      <div
        role="group"
        aria-label={name || "Group"}
        title={waits ? asked : undefined}
        onDoubleClick={() => fold(id, false)}
        data-over={over || undefined}
        className={cn(
          "group-head card-node relative flex size-full flex-col justify-between rounded-xl border bg-card p-2.5 shadow-[0_1px_2px_rgb(0_0_0/.12),0_8px_24px_-12px_rgb(0_0_0/.35)] transition-[border-color,opacity,box-shadow] duration-200",
          over && "border-work ring-3 ring-work/25",
          stateStyle(state)
        )}
      >
        <Handle
          type="target"
          id="in"
          position={Position.Top}
          isConnectable={false}
        />
        {live && <Live actions={actions} />}
        <div className="flex items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted">
            <Folder className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <Name id={id} name={name} />
            <span
              className={cn(
                "block truncate text-xs leading-4 text-muted-foreground",
                waits && "text-you",
                state === StepState.WORKING && "text-work",
                state === undefined && "px-1"
              )}
            >
              {status}
            </span>
          </span>
          {toggle}
        </div>
        <div className="flex items-center">
          <Kinds steps={steps} states={data.states} />
          {remove}
        </div>
        <span className="far-name" aria-hidden>
          {name || "Group"}
        </span>
        <Handle
          type="source"
          id="out"
          position={Position.Bottom}
          isConnectable={false}
        />
      </div>
    </div>
  )
}, sameData)
