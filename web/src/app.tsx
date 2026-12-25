import { useEffect, useState } from "react"
import { createClient } from "@connectrpc/connect"
import { createConnectTransport } from "@connectrpc/connect-web"
import {
  TrialService,
  type WatchTrialResponse,
} from "./gen/factory/v1/trial_pb"

const server = createClient(
  TrialService,
  createConnectTransport({ baseUrl: location.origin })
)

async function follow(
  signal: AbortSignal,
  show: (now: WatchTrialResponse) => void
) {
  for await (const now of server.watchTrial({}, { signal })) show(now)
}

/** shortcut: shows the trial path only, replaced by the frame of the app (task 3.2). */
export function App() {
  const [now, setNow] = useState<WatchTrialResponse>()
  useEffect(() => {
    const page = new AbortController()
    follow(page.signal, setNow).catch(
      (e) => page.signal.aborted || console.error(e)
    )
    return () => page.abort()
  }, [])
  return (
    <main>
      <h1>AI Node Factory</h1>
      <p role="status">{now && (now.step || "finished")}</p>
      {now?.waiting && (
        <form
          action={async (form) => {
            await server.answerTrial({ answer: String(form.get("answer")) })
          }}
        >
          <label>
            Answer <input name="answer" required />
          </label>
          <button>Send</button>
        </form>
      )}
    </main>
  )
}
