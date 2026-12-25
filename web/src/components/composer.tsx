import { ArrowUp } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Actions } from "./frame"

/** The message box. Keeps the text when the message could not be sent. */
export function Composer({
  label,
  placeholder,
  onSend,
}: {
  label: string
  placeholder: string
  onSend: (text: string) => Promise<unknown>
}) {
  const [text, setText] = useState("")
  const submit = async () => {
    if (!text.trim()) return
    setText("")
    // Unless something else was typed meanwhile.
    if (!(await onSend(text))) setText((now) => now || text)
  }
  return (
    <form
      className="m-3 mt-0 flex items-end gap-1.5 rounded-lg border bg-card p-1.5 transition-colors focus-within:border-ring"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <Actions>
        <textarea
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault()
              void submit()
            }
          }}
          aria-label={label}
          placeholder={placeholder}
          className="field-sizing-content max-h-40 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-1 text-[13px] leading-5 outline-none placeholder:text-muted-foreground"
        />
        <Button
          size="icon-sm"
          type="submit"
          aria-label="Send"
          disabled={!text.trim()}
        >
          <ArrowUp />
        </Button>
      </Actions>
    </form>
  )
}
