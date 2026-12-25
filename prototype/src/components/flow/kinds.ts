import {
  Bot,
  Flag,
  Folder,
  FlaskConical,
  Lightbulb,
  Split,
  UserCheck,
  Workflow,
  type LucideIcon,
} from "lucide-react"
import type { Kind } from "@/lib/workflow"

export const kinds: Record<
  Kind,
  { label: string; about: string; icon: LucideIcon; tint: string }
> = {
  start: {
    label: "Start",
    about: "Your request",
    icon: Lightbulb,
    tint: "bg-muted text-foreground",
  },
  step: {
    label: "Claude step",
    about: "Claude does a piece of work",
    icon: Bot,
    tint: "bg-work/15 text-work",
  },
  decision: {
    label: "Intersection",
    about: "Claude picks a path, or asks you when unsure",
    icon: Split,
    tint: "bg-decision/15 text-decision",
  },
  check: {
    label: "Check",
    about: "A command passes or fails",
    icon: FlaskConical,
    tint: "bg-check/15 text-check",
  },
  approval: {
    label: "Your approval",
    about: "Waits until you say yes",
    icon: UserCheck,
    tint: "bg-you/15 text-you",
  },
  workflow: {
    label: "Workflow",
    about: "Starts another workflow",
    icon: Workflow,
    tint: "bg-nested/15 text-nested",
  },
  end: {
    label: "End",
    about: "The result",
    icon: Flag,
    tint: "bg-muted text-foreground",
  },
}
export const addable: Kind[] = [
  "step",
  "decision",
  "check",
  "approval",
  "workflow",
  "end",
]
/** What the palette offers: the steps, and groups to put them in. */
export const palette = {
  ...kinds,
  group: {
    label: "Group",
    icon: Folder,
    tint: "bg-muted text-foreground",
  },
}
export const DRAG = "application/x-node-kind"
