import { toast } from "sonner"
import { showRequest } from "@/components/ask-card"
import { RunState, type RunLine } from "@/gen/factory/v1/session_service_pb"
import { go } from "./address"
import { arrange } from "./session"

const REFUSED =
  "Your browser refuses notifications from this page. Allow them in the settings of the site, on the left of its address, then turn them on again."

export async function turnNotifications(on: boolean) {
  if (on && (await Notification.requestPermission()) !== "granted") {
    toast.error(REFUSED, { duration: 10000 })
    return
  }
  arrange({ notifications: on })
}

const waitingRuns = (lines: RunLine[]) =>
  lines.filter((r) => r.state === RunState.WAITING)

/** Tells about the runs that began to wait since `before`, when the page is not in front. */
export function notify(before: RunLine[], now: RunLine[]) {
  if (document.hasFocus() || Notification.permission !== "granted") return
  const known = new Map(waitingRuns(before).map((r) => [r.id, r.status]))
  for (const run of waitingRuns(now)) {
    if (known.get(run.id) === run.status) continue
    // The tag keeps two tabs of the same session from notifying twice.
    const notification = new Notification(run.title, {
      body: run.status,
      tag: run.id,
    })
    notification.onclick = () => {
      window.focus()
      go({ name: "run", id: run.id })
      // Once the run is on screen.
      setTimeout(showRequest, 500)
      notification.close()
    }
  }
}
