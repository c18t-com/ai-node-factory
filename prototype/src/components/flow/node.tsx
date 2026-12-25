import {
  Handle,
  Position,
  useUpdateNodeInternals,
  type NodeProps,
} from "@xyflow/react"
import {
  Check,
  FileText,
  Hand,
  MessageCircleQuestion,
  Terminal,
  TriangleAlert,
} from "lucide-react"
import { createContext, memo, useContext, useEffect } from "react"
import { useStore } from "@/lib/store"
import { cn } from "@/lib/utils"
import {
  nodeHeight,
  nodeWidth,
  type FlowNode,
  type NodeData,
  type Problem,
  type Status,
} from "@/lib/workflow"
import { DocChip } from "../doc-card"
import { Live, Tally } from "./activity"
import { kinds } from "./kinds"
import { Preview } from "./preview"

export const Problems = createContext<Problem[]>([])

const running: Partial<Record<Status, string>> = {
  work: "Claude is working",
  you: "Waiting for you",
  done: "Done",
  skipped: "Not taken",
}
const doubts = {
  ask: "Not sure? Asks you",
  always: "Always asks you",
  never: "Never asks, picks the closest",
}

/** The workflow a step starts, drawn small. */
function Target({ id }: { id?: string }) {
  const target = useStore((s) => s.workflows.find((w) => w.id === id))
  return (
    <div className="mx-3 mb-3 flex h-20 items-center gap-3 rounded-lg bg-canvas px-2 text-xs">
      {target ? (
        <>
          <span className="h-16 w-20 shrink-0">
            <Preview workflow={target} />
          </span>
          <span className="min-w-0">
            <span className="block truncate font-medium">{target.name}</span>
            <span className="text-muted-foreground">
              {target.nodes.length} steps
            </span>
          </span>
        </>
      ) : (
        <span className="px-1 text-muted-foreground">No workflow chosen</span>
      )}
    </div>
  )
}

/** During a run every step gets new data at each beat: redraw only those that changed. */
const same = (a: NodeProps<FlowNode>, b: NodeProps<FlowNode>) =>
  a.selected === b.selected &&
  a.isConnectable === b.isConnectable &&
  a.data.history?.length === b.data.history?.length &&
  (Object.keys({ ...a.data, ...b.data }) as (keyof NodeData)[]).every(
    (k) => k === "history" || a.data[k] === b.data[k]
  )

export const CardNode = memo(function CardNode({
  id,
  data,
  selected,
  isConnectable,
}: NodeProps<FlowNode>) {
  const { kind, name, status, branches } = data
  const { icon: Icon, label, tint } = kinds[kind]
  const trouble = useContext(Problems).filter((p) => p.node === id)
  const refresh = useUpdateNodeInternals()
  const shape = branches?.map((b) => b.id).join()
  useEffect(() => {
    refresh(id)
  }, [id, shape, refresh])

  const small = kind === "start" || kind === "end"
  const state = status && running[status]
  return (
    <div
      style={{ width: nodeWidth(data), height: nodeHeight(data) }}
      className={cn(
        "card-node relative flex flex-col rounded-xl border bg-card text-card-foreground shadow-[0_1px_2px_rgb(0_0_0/.12),0_8px_24px_-12px_rgb(0_0_0/.35)] transition-[border-color,opacity]",
        !status && "hover:border-muted-foreground/50",
        selected && "border-work! ring-3 ring-work/25",
        status === "work" && "node-work border-work/40",
        status === "you" && "node-you border-you",
        status === "done" && "border-done/50",
        status === "skipped" && "opacity-45"
      )}
    >
      {kind !== "start" && (
        <Handle
          type="target"
          id="in"
          position={Position.Top}
          isConnectable={isConnectable}
        />
      )}
      {data.doc && (
        <div className="nodrag nopan absolute bottom-[calc(100%-10px)] left-[calc(50%+14px)] z-10">
          <DocChip doc={data.doc} />
        </div>
      )}
      {data.doing && <Live doing={data.doing} actions={data.history ?? []} />}
      <div
        className={cn(
          "flex items-center gap-2.5",
          small ? "h-12 px-2.5" : "px-3 py-2.5"
        )}
      >
        <span
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-lg",
            small && "size-7",
            tint
          )}
        >
          <Icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm leading-5 font-medium">
            {name || "Untitled"}
          </span>
          {!small && (
            <span
              className={cn(
                "block truncate text-xs leading-4 text-muted-foreground",
                status === "you" && "text-you",
                status === "work" && "text-work"
              )}
            >
              {state ?? label}
            </span>
          )}
        </span>
        {status === "done" && (
          <Check className="size-4 shrink-0 text-done" aria-hidden />
        )}
        {!status && trouble.length > 0 && (
          <span
            title={trouble.map((t) => t.text).join("\n")}
            className="text-you"
          >
            <TriangleAlert
              className="size-4"
              aria-label={trouble.map((t) => t.text).join(". ")}
            />
          </span>
        )}
      </div>

      {kind === "step" && (
        <div className="space-y-2 px-3 pb-3 text-xs leading-4 text-muted-foreground">
          <p className="line-clamp-2">
            {data.prompt || "Tell Claude what to do here"}
          </p>
          {(data.questions || data.commands === "ask" || data.document) && (
            <p className="flex gap-3">
              {data.questions && (
                <span className="flex items-center gap-1">
                  <MessageCircleQuestion className="size-3.5" />
                  May ask
                </span>
              )}
              {data.commands === "ask" && (
                <span className="flex items-center gap-1">
                  <Terminal className="size-3.5" />
                  Asks before commands
                </span>
              )}
              {data.document && (
                <span className="flex min-w-0 items-center gap-1">
                  <FileText className="size-3.5 shrink-0" />
                  <span className="truncate">
                    {data.document.split("/").at(-1)}
                  </span>
                </span>
              )}
            </p>
          )}
        </div>
      )}
      {kind === "check" && (
        <ul className="mx-3 mb-2.5 space-y-1 text-xs">
          {!data.checks?.length && (
            <li className="py-1 text-muted-foreground">No command yet</li>
          )}
          {data.checks?.slice(0, data.checks.length > 3 ? 2 : 3).map((c) => (
            <li
              key={c.id}
              className="flex h-6 items-center gap-2 rounded-md bg-muted px-2"
            >
              <span className="min-w-0 flex-1 truncate font-mono">
                {c.run || "empty"}
              </span>
              {c.optional && (
                <span className="text-muted-foreground">may fail</span>
              )}
            </li>
          ))}
          {data.checks && data.checks.length > 3 && (
            <li className="flex h-6 items-center px-2 text-muted-foreground">
              and {data.checks.length - 2} more
            </li>
          )}
        </ul>
      )}

      {kind === "decision" && (
        <p className="flex items-center gap-1.5 px-3 pb-2.5 text-xs text-muted-foreground">
          <Hand
            className={cn("size-3.5", data.doubt !== "never" && "text-you")}
          />
          {doubts[data.doubt ?? "ask"]}
        </p>
      )}
      {kind === "workflow" && <Target id={data.workflow} />}
      {/* Seen from afar, only the name matters. */}
      <span className="far-name" aria-hidden>
        {name || "Untitled"}
      </span>
      {data.history && data.history.length > 0 && (
        <Tally actions={data.history} name={name} />
      )}
      {branches && (
        <ul className="mt-auto grid auto-cols-fr grid-flow-col divide-x border-t">
          {branches.map((b) => (
            <li
              key={b.id}
              className="relative grid h-11 min-w-0 place-items-center px-2 text-center text-xs leading-4 font-medium"
            >
              <span className="line-clamp-2">{b.label || "Unnamed path"}</span>
              <Handle
                type="source"
                id={b.id}
                position={Position.Bottom}
                isConnectable={isConnectable}
                aria-label={`Output ${b.label}`}
              />
            </li>
          ))}
        </ul>
      )}
      {!branches && kind !== "end" && (
        <Handle
          type="source"
          id="out"
          position={Position.Bottom}
          isConnectable={isConnectable}
          aria-label="Output"
        />
      )}
    </div>
  )
}, same)
