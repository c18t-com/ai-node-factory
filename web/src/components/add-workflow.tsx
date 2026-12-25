import { Plus, Upload } from "lucide-react"
import { useRef } from "react"
import { Button } from "@/components/ui/button"
import { go } from "@/lib/address"
import { send, workflows } from "@/lib/server"

const openEditor = (added: { id: string } | undefined) =>
  added && go({ name: "workflow", id: added.id })

export const createWorkflow = async () =>
  openEditor(await send(workflows.createWorkflow({})))

export function ImportButton() {
  const picker = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={picker}
        type="file"
        aria-label="File to import"
        accept="application/json,.json"
        className="hidden"
        onChange={async (e) => {
          const picked = e.target.files?.[0]
          // The same file can be picked again.
          e.target.value = ""
          if (!picked) return
          const file = new Uint8Array(await picked.arrayBuffer())
          openEditor(await send(workflows.importWorkflow({ file })))
        }}
      />
      <Button variant="ghost" onClick={() => picker.current?.click()}>
        <Upload />
        Import
      </Button>
    </>
  )
}

export const CreateButton = () => (
  <Button variant="outline" onClick={createWorkflow}>
    <Plus />
    New workflow
  </Button>
)

/** In place of the workflows, when there is none. */
export const NoWorkflow = () => (
  <div className="flex animate-in flex-col items-center gap-4 rounded-2xl border border-dashed px-6 py-14 text-center text-sm text-muted-foreground duration-300 fade-in">
    <p>
      No workflow yet. Create one, or import a file someone shared with you.
    </p>
    <div className="flex gap-2">
      <ImportButton />
      <CreateButton />
    </div>
  </div>
)
