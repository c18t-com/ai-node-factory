import { Play, Trash2 } from "lucide-react"
import { useDeferredValue } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import type { WorkflowCard } from "@/gen/factory/v1/session_service_pb"
import { go, to } from "@/lib/address"
import { send, workflows as server } from "@/lib/server"
import { setDraft, useSession } from "@/lib/session"
import { CreateButton, ImportButton, NoWorkflow } from "./add-workflow"
import { Preview } from "./flow/preview"
import { Actions, TopBar } from "./frame"
import { Moving } from "./motion"

/** How long Undo stays, in milliseconds. */
export const UNDO = 8000

export async function deleteWorkflow(id: string, name: string) {
  if (!(await send(server.deleteWorkflow({ id })))) return
  toast(`"${name}" is deleted`, {
    duration: UNDO,
    action: {
      label: "Undo",
      onClick: () => void send(server.restoreWorkflow({ id })),
    },
  })
}

export function chooseWorkflow(id: string) {
  setDraft({ workflow: id })
  go({ name: "home" })
}

function Card({ card }: { card: WorkflowCard }) {
  const { preview, drawing, subtitle } = card
  if (!preview || !drawing) return null
  const { id, name } = preview
  return (
    <li className="group relative overflow-hidden rounded-xl border bg-card transition-colors hover:border-muted-foreground/50">
      <a
        {...to({ name: "workflow", id })}
        className="block outline-none focus-visible:bg-accent"
      >
        <span className="block h-52 border-b bg-canvas p-3">
          <Preview workflow={preview} drawing={drawing} />
        </span>
        <span className="block p-4 pr-32">
          <span className="block truncate text-sm font-medium">{name}</span>
          <span className="block truncate text-sm text-muted-foreground">
            {subtitle}
          </span>
        </span>
      </a>
      <div className="absolute right-4 bottom-5 flex gap-1">
        <Actions>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
            aria-label={`Delete ${name}`}
            title="Delete"
            onClick={() => deleteWorkflow(id, name)}
          >
            <Trash2 />
          </Button>
          <Button
            variant="secondary"
            size="sm"
            aria-label={`Run ${name}`}
            onClick={() => chooseWorkflow(id)}
          >
            <Play />
            Run
          </Button>
        </Actions>
      </div>
    </li>
  )
}

/** Every workflow at a glance: open one to edit it, or run it from home. */
export function Workflows() {
  const all = useDeferredValue(useSession((s) => s.now?.workflows))
  return (
    <>
      <TopBar>
        <h1 className="flex-1 text-sm font-medium">Workflows</h1>
        <Actions>
          <ImportButton />
          <CreateButton />
        </Actions>
      </TopBar>
      <main className="flex-1 [scrollbar-width:thin] overflow-y-auto">
        <div className="mx-auto max-w-7xl px-6 py-10">
          {all?.length === 0 && (
            <Actions>
              <NoWorkflow />
            </Actions>
          )}
          <ul
            aria-label="Workflows"
            className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
          >
            {all?.map((card) => (
              <Moving key={card.preview?.id}>
                <Card card={card} />
              </Moving>
            ))}
          </ul>
        </div>
      </main>
    </>
  )
}
