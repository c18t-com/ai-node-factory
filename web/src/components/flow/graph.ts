import { Position, type Edge, type Node } from "@xyflow/react"
import type { Card, Drawing } from "@/gen/factory/v1/drawing_pb"
import type { Action, Document } from "@/gen/factory/v1/run_pb"
import { StepState } from "@/gen/factory/v1/run_service_pb"
import type {
  Box,
  ClaudeStep,
  Group,
  Step,
  Workflow,
} from "@/gen/factory/v1/workflow_pb"

/** What a run shows on a step or on a folded group. */
export type Shown = {
  state?: StepState
  /** What the developer is asked there, in a few words. */
  asked?: string
  /** What Claude did there. It is working there when `live` is set. */
  actions?: Action[]
  live?: boolean
}
export type StepNode = Node<
  Shown & {
    step: Step
    card: Card
    document?: Document
    run?: string
    problems?: string[]
    /** What a Claude step uses, when it follows the workflow. */
    uses?: ClaudeStep
  },
  "step"
>
export type GroupNode = Node<
  Shown & {
    group: Group
    card: Card
    steps: Step[]
    states?: Record<string, StepState>
    /** Name of the step where Claude is. */
    at?: string
    /** A step is about to be dropped here. */
    over?: boolean
  },
  "folder"
>
export type FlowNode = StepNode | GroupNode
export type FlowLink = Edge<
  {
    followed: boolean
    folded: boolean
    moving?: boolean
    /** One of its steps is selected. */
    highlighted?: boolean
  },
  "link"
>

/** Cards that are not at their place: being dragged, or on their way. */
export type Boxes = Record<string, Pick<Box, "x" | "y" | "width" | "height">>

const DOT = 12

/** Size and handles of a card, so that the canvas can skip drawing those that are off screen. */
function placed(
  card: Card,
  takesLinks: boolean,
  box: Boxes[string] | undefined
) {
  const { x = 0, y = 0, width = 0, height = 0 } = box ?? card.box ?? {}
  const dot = { width: DOT, height: DOT }
  return {
    position: { x, y },
    width,
    height,
    measured: { width, height },
    handles: [
      ...(takesLinks
        ? [
            {
              ...dot,
              id: "in",
              type: "target" as const,
              position: Position.Top,
              x: (width - DOT) / 2,
              y: -DOT / 2,
            },
          ]
        : []),
      ...card.outputs.map((o, i) => ({
        ...dot,
        id: o.id,
        type: "source" as const,
        position: Position.Bottom,
        x: (width * (i + 0.5)) / card.outputs.length - DOT / 2,
        y: height - DOT / 2,
      })),
    ],
  }
}

export function stepNodes(
  workflow: Workflow,
  drawing: Drawing,
  boxes: Boxes,
  show: (step: Step) => Partial<StepNode["data"]>
) {
  return workflow.steps.flatMap((step): StepNode[] => {
    const card = drawing.cards[step.id]
    if (!card) return []
    const data = { step, card, ...show(step) }
    return [
      {
        id: step.id,
        type: "step",
        ...placed(card, step.kind.case !== "start", boxes[step.id]),
        ariaLabel: step.name,
        deletable: step.kind.case !== "start",
        // What pops beside a step covers its neighbours.
        zIndex: data.live ? 2 : data.document ? 1 : 0,
        data,
      },
    ]
  })
}

export function groupNodes(
  workflow: Workflow,
  drawing: Drawing,
  boxes: Boxes,
  show: (group: Group, steps: Step[]) => Partial<GroupNode["data"]>
) {
  return workflow.groups.flatMap((group): GroupNode[] => {
    const card = drawing.cards[group.id]
    if (!card) return []
    const steps = workflow.steps.filter((s) => group.steps.includes(s.id))
    const data = { group, card, steps, ...show(group, steps) }
    return [
      {
        id: group.id,
        type: "folder",
        ...placed(card, group.folded, boxes[group.id]),
        ariaLabel: group.name || "Group",
        dragHandle: ".group-head",
        selectable: false,
        deletable: false,
        connectable: false,
        focusable: false,
        zIndex: group.folded ? (data.live ? 2 : 0) : -1,
        // The frame lets clicks through to the canvas, its header does not.
        style: { pointerEvents: group.folded ? "all" : "none" },
        data,
      },
    ]
  })
}

export const links = (drawing: Drawing, moving?: string) =>
  drawing.links.map((l): FlowLink & { data: object } => ({
    id: l.id,
    type: "link",
    source: l.from,
    sourceHandle: l.output,
    target: l.to,
    targetHandle: "in",
    ...(l.folded && {
      selectable: false,
      deletable: false,
      reconnectable: false,
    }),
    data: { followed: l.followed, folded: l.folded, moving: l.id === moving },
  }))

/** Redraws a card only when something it shows changed: the canvas gives new data to all of them at each message. */
export function sameData(
  a: { data: object; selected?: boolean; isConnectable?: boolean },
  b: { data: object; selected?: boolean; isConnectable?: boolean }
) {
  const [before, now] = [a.data, b.data] as Record<string, unknown>[]
  return (
    a.selected === b.selected &&
    a.isConnectable === b.isConnectable &&
    Object.keys({ ...before, ...now }).every((k) => same(before[k], now[k]))
  )
}
const same = (a: unknown, b: unknown): boolean =>
  a === b ||
  (Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((x, i) => x === b[i]))
