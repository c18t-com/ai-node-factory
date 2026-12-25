import { ArrowRight } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { folder } from "@/lib/session"
import { useStore } from "@/lib/store"
import { problems, type Workflow } from "@/lib/workflow"

/** Where a run starts: the request, and the workflow it goes through. */
export function RequestBox({
  workflow,
  onPick,
}: {
  workflow?: Workflow
  onPick: (id: string) => void
}) {
  const { workflows, start } = useStore()
  const [request, setRequest] = useState("")
  const expects = (
    workflow?.nodes.find((n) => n.data.kind === "start")?.data.expects ?? []
  ).filter((e) => e.trim())
  const broken = workflow ? problems(workflow, workflows).length : 0
  const ready = !!request.trim() && !!workflow && !broken
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) start(request.trim(), workflow.id)
      }}
    >
      <label
        htmlFor="request"
        className="block text-xl font-semibold tracking-tight"
      >
        What do you want to build in {folder}?
      </label>
      <div className="rounded-2xl border bg-card p-3 shadow-sm transition-colors focus-within:border-ring">
        <textarea
          id="request"
          autoFocus
          rows={1}
          value={request}
          onChange={(e) => setRequest(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault()
              e.currentTarget.form?.requestSubmit()
            }
          }}
          placeholder="Add a button to export invoices"
          className="block field-sizing-content max-h-60 w-full resize-none bg-transparent p-2 text-base outline-none placeholder:text-muted-foreground"
        />
        {expects.length > 0 && (
          <p className="px-2 pb-3 text-sm text-muted-foreground">
            Worth mentioning: {expects.join(", ")}
          </p>
        )}
        <div className="flex items-center gap-3 pl-2">
          <div className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
            {!workflow ? (
              "Create a workflow first"
            ) : (
              <>
                <PickWorkflow value={workflow.id} onPick={onPick} />
                {broken > 0 && (
                  <span className="ml-2 text-you">
                    {broken} {broken > 1 ? "problems" : "problem"} to fix
                  </span>
                )}
              </>
            )}
          </div>
          <Button size="lg" type="submit" disabled={!ready}>
            Start
            <ArrowRight />
          </Button>
        </div>
      </div>
    </form>
  )
}

function PickWorkflow({
  value,
  onPick,
}: {
  value: string
  onPick: (id: string) => void
}) {
  const workflows = useStore((s) => s.workflows)
  return (
    <Select value={value} onValueChange={onPick}>
      <SelectTrigger size="sm" aria-label="Workflow" className="max-w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {workflows.map((w) => (
          <SelectItem key={w.id} value={w.id}>
            {w.name || "Untitled"}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
