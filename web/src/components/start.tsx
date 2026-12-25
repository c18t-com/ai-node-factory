import { ArrowRight } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { WorkflowCard } from "@/gen/factory/v1/session_service_pb"
import { go, to } from "@/lib/address"
import { runs, send } from "@/lib/server"
import { saveDraft, setDraft, useDraft, useSession } from "@/lib/session"
import { plural } from "@/lib/steps"

function PickWorkflow({ value, all }: { value: string; all: WorkflowCard[] }) {
  return (
    <Select value={value} onValueChange={(workflow) => setDraft({ workflow })}>
      <SelectTrigger size="sm" aria-label="Workflow" className="max-w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {all.map(({ preview }) => (
          <SelectItem key={preview?.id} value={preview?.id ?? ""}>
            {preview?.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Commands that the developer did not write: nothing starts before they are accepted. */
function AcceptCommands({
  commands,
  onAccept,
  onRefuse,
}: {
  commands: string[]
  onAccept: () => void
  onRefuse: () => void
}) {
  return (
    <Dialog open={commands.length > 0} onOpenChange={onRefuse}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Accept these commands?</DialogTitle>
          <DialogDescription>
            You did not write this workflow yourself. It runs these commands on
            your machine without asking again.
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-80 [scrollbar-width:thin] space-y-1.5 overflow-y-auto">
          {commands.map((c) => (
            <li
              key={c}
              className="rounded-md bg-canvas px-2.5 py-1.5 font-mono text-xs wrap-anywhere whitespace-pre-wrap"
            >
              {c}
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={onRefuse}>
            Do not start
          </Button>
          <Button onClick={onAccept}>Accept and start</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Where a run starts: the request, and the workflow it goes through. */
export function RequestBox() {
  const folder = useSession((s) => s.now?.folder)
  const all = useSession((s) => s.now?.workflows)
  const draft = useDraft()
  const [toAccept, setToAccept] = useState<string[]>([])
  if (!all || !draft) return null
  const chosen = all.find((w) => w.preview?.id === draft.workflow)
  const { request, workflow } = draft

  const start = async (accepted: string[]) => {
    await saveDraft()
    const started = await send(runs.startRun({ workflow, request, accepted }))
    setToAccept(started?.toAccept ?? [])
    if (started?.id) go({ name: "run", id: started.id })
  }
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        void start([])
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
          required
          rows={1}
          value={request}
          onChange={(e) => setDraft({ request: e.target.value })}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault()
              e.currentTarget.form?.requestSubmit()
            }
          }}
          placeholder="Add a button to export invoices"
          className="block field-sizing-content max-h-60 w-full resize-none bg-transparent p-2 text-base outline-none placeholder:text-muted-foreground"
        />
        {chosen && chosen.mentions.length > 0 && (
          <p className="animate-in px-2 pb-3 text-sm text-muted-foreground duration-300 fade-in">
            Worth mentioning: {chosen.mentions.join(", ")}
          </p>
        )}
        <div className="flex items-center gap-3 pl-2">
          <div className="flex min-w-0 flex-1 items-center gap-3 text-sm">
            <PickWorkflow value={workflow} all={all} />
            {chosen && chosen.problems > 0 && (
              <a
                {...to({ name: "workflow", id: workflow })}
                className="animate-in truncate rounded text-you underline-offset-4 duration-300 outline-none fade-in hover:underline focus-visible:underline"
              >
                {plural(chosen.problems, "problem")} to fix first
              </a>
            )}
          </div>
          <Button
            size="lg"
            type="submit"
            disabled={!request.trim() || !chosen || chosen.problems > 0}
          >
            Start
            <ArrowRight />
          </Button>
        </div>
      </div>
      <AcceptCommands
        commands={toAccept}
        onAccept={() => void start(toAccept)}
        onRefuse={() => setToAccept([])}
      />
    </form>
  )
}
