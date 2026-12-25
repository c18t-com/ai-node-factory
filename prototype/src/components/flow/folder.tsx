import { Handle, Position, type Node, type NodeProps } from "@xyflow/react"
import { ChevronDown, ChevronRight, Folder, FolderOpen, X } from "lucide-react"
import { createContext, memo, useContext } from "react"
import { Button } from "@/components/ui/button"
import { frame } from "@/lib/groups"
import { cn } from "@/lib/utils"
import type { Action, Doing, Group, Kind, Status } from "@/lib/workflow"
import { Live } from "./activity"
import { kinds } from "./kinds"

export type FolderNode = Node<
  {
    group: Group
    steps: { kind: Kind; name: string; status?: Status }[]
    /** a step is about to be dropped here */
    over?: boolean
    /** during a run */
    status?: Status
    at?: string
    doing?: Doing
    history?: Action[]
  },
  "folder"
>

export const FolderTools = createContext<{
  toggle: (id: string) => void
  /** only while editing */
  rename?: (id: string, name: string) => void
  ungroup?: (id: string) => void
}>({ toggle: () => {} })

/** A group for the canvas: a frame behind its steps, or a card once folded. */
export function folderNode(
  group: Group,
  data: Omit<FolderNode["data"], "group">,
  editable: boolean
): FolderNode {
  const { x, y, w, h } = frame(group)
  const handle = { width: 12, height: 12, x: w / 2 - 6 }
  return {
    id: group.id,
    type: "folder",
    position: { x, y },
    width: w,
    height: h,
    measured: { width: w, height: h },
    data: { ...data, group },
    draggable: editable,
    dragHandle: ".folder-head",
    selectable: false,
    deletable: false,
    connectable: false,
    focusable: false,
    zIndex: group.folded ? (data.doing ? 2 : 0) : -1,
    // The frame lets clicks through to the canvas, its header does not.
    style: { pointerEvents: group.folded ? "all" : "none" },
    handles: group.folded
      ? [
          {
            ...handle,
            id: "in",
            type: "target",
            position: Position.Top,
            y: -6,
          },
          {
            ...handle,
            id: "out",
            type: "source",
            position: Position.Bottom,
            y: h - 6,
          },
        ]
      : [],
  }
}

const label: Partial<Record<Status, string>> = {
  you: "Waiting for you",
  done: "Done",
  skipped: "Not taken",
}

function Name({ group }: { group: Group }) {
  const { rename } = useContext(FolderTools)
  if (!rename)
    return (
      <span className="block truncate text-sm leading-5 font-medium">
        {group.name || "Group"}
      </span>
    )
  return (
    <input
      aria-label="Group name"
      autoFocus={!group.name}
      value={group.name}
      placeholder="Name this group"
      onChange={(e) => rename(group.id, e.target.value)}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className="nodrag field-sizing-content h-6 max-w-full min-w-16 rounded bg-transparent px-1 text-sm font-medium outline-none placeholder:text-muted-foreground hover:bg-accent focus-visible:bg-accent"
    />
  )
}

export const FolderView = memo(function FolderView({
  data: { group, steps, over, status, at, doing, history },
}: NodeProps<FolderNode>) {
  const { toggle, ungroup } = useContext(FolderTools)
  const count = `${steps.length} ${steps.length === 1 ? "step" : "steps"}`
  const fold = (
    <Button
      variant="ghost"
      size="icon-sm"
      className="nodrag text-muted-foreground"
      aria-expanded={!group.folded}
      aria-label={`${group.folded ? "Unfold" : "Fold"} ${group.name || "group"}`}
      title={group.folded ? "Unfold" : "Fold"}
      onClick={() => toggle(group.id)}
    >
      {group.folded ? <ChevronRight /> : <ChevronDown />}
    </Button>
  )
  if (!group.folded)
    return (
      <div
        className={cn(
          "size-full rounded-2xl border border-dashed border-muted-foreground/35 bg-muted-foreground/5 transition-colors",
          over && "border-solid border-work bg-work/10"
        )}
      >
        <div className="folder-head pointer-events-auto flex h-11 items-center gap-1 rounded-t-2xl px-2">
          {fold}
          <FolderOpen className="mr-1 size-4 shrink-0 text-muted-foreground" />
          <Name group={group} />
          <span className="shrink-0 px-1 text-xs text-muted-foreground">
            {count}
          </span>
          {ungroup && (
            <Button
              variant="ghost"
              size="icon-sm"
              className="nodrag ml-auto text-muted-foreground"
              aria-label={`Ungroup ${group.name}`}
              title="Ungroup, the steps stay"
              onClick={() => ungroup(group.id)}
            >
              <X />
            </Button>
          )}
        </div>
        {steps.length === 0 && (
          <p className="px-4 pt-10 text-center text-sm text-muted-foreground">
            Drop steps here
          </p>
        )}
      </div>
    )
  return (
    <div
      onDoubleClick={() => toggle(group.id)}
      className={cn(
        "folder-head card-node relative flex size-full flex-col justify-between rounded-xl border bg-card p-2.5 shadow-[0_1px_2px_rgb(0_0_0/.12),0_8px_24px_-12px_rgb(0_0_0/.35)] transition-[border-color,opacity]",
        over && "border-work ring-3 ring-work/25",
        status === "work" && "node-work border-work/40",
        status === "you" && "node-you border-you",
        status === "done" && "border-done/50",
        status === "skipped" && "opacity-45"
      )}
    >
      <Handle
        type="target"
        id="in"
        position={Position.Top}
        isConnectable={false}
      />
      {doing && <Live doing={doing} actions={history ?? []} />}
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted">
          <Folder className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <Name group={group} />
          <span
            className={cn(
              "block truncate text-xs leading-4 text-muted-foreground",
              status === "you" && "text-you",
              status === "work" && "text-work",
              !status && "px-1"
            )}
          >
            {(status === "work" ? at : status && label[status]) ?? count}
          </span>
        </span>
        {fold}
      </div>
      <div className="flex gap-1">
        {steps.slice(0, steps.length > 9 ? 8 : 9).map((s, i) => {
          const { icon: Icon, tint } = kinds[s.kind]
          return (
            <span
              key={i}
              title={s.name}
              className={cn(
                "grid size-5 place-items-center rounded",
                s.status === "done" ? "bg-done/15 text-done" : tint,
                (s.status === "todo" || s.status === "skipped") && "opacity-45",
                s.status === "you" && "bg-you text-background"
              )}
            >
              <Icon className="size-3" />
            </span>
          )
        })}
        {steps.length > 9 && (
          <span className="grid h-5 place-items-center px-1 text-xs text-muted-foreground tabular-nums">
            +{steps.length - 8}
          </span>
        )}
      </div>
      <span className="far-name" aria-hidden>
        {group.name || "Group"}
      </span>
      <Handle
        type="source"
        id="out"
        position={Position.Bottom}
        isConnectable={false}
      />
    </div>
  )
})
