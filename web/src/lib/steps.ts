import {
  Bot,
  Flag,
  FlaskConical,
  Folder,
  Lightbulb,
  Split,
  UserCheck,
  Workflow as WorkflowIcon,
  type LucideIcon,
} from "lucide-react"
import type { Step } from "@/gen/factory/v1/workflow_pb"

export type Kind = NonNullable<Step["kind"]["case"]>

type Look = { label: string; icon: LucideIcon; tint: string; color: string }
/** What the developer can add to a workflow. */
export type Tile = Exclude<Kind, "start"> | "group"

export const looks: Record<Kind, Look> = {
  start: {
    label: "Start",
    icon: Lightbulb,
    tint: "bg-muted text-foreground",
    color: "var(--muted-foreground)",
  },
  claude: {
    label: "Claude step",
    icon: Bot,
    tint: "bg-work/15 text-work",
    color: "var(--work)",
  },
  intersection: {
    label: "Intersection",
    icon: Split,
    tint: "bg-decision/15 text-decision",
    color: "var(--decision)",
  },
  check: {
    label: "Check",
    icon: FlaskConical,
    tint: "bg-check/15 text-check",
    color: "var(--check)",
  },
  approval: {
    label: "Your approval",
    icon: UserCheck,
    tint: "bg-you/15 text-you",
    color: "var(--you)",
  },
  runWorkflow: {
    label: "Workflow",
    icon: WorkflowIcon,
    tint: "bg-nested/15 text-nested",
    color: "var(--nested)",
  },
  end: {
    label: "End",
    icon: Flag,
    tint: "bg-muted text-foreground",
    color: "var(--muted-foreground)",
  },
}

export const tiles: Record<Tile, Pick<Look, "label" | "icon" | "tint">> = {
  claude: looks.claude,
  intersection: looks.intersection,
  check: looks.check,
  approval: looks.approval,
  runWorkflow: looks.runWorkflow,
  end: looks.end,
  group: { label: "Group", icon: Folder, tint: "bg-muted text-foreground" },
}

export const lookOf = (step: Step | undefined) =>
  looks[step?.kind.case ?? "start"]

export const plural = (n: number, word: string) =>
  `${n} ${word}${n === 1 ? "" : "s"}`
