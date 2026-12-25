import {
  Code,
  ConnectError,
  createClient,
  type CallOptions,
} from "@connectrpc/connect"
import { createConnectTransport } from "@connectrpc/connect-web"
import { toast } from "sonner"
import { RunService } from "@/gen/factory/v1/run_service_pb"
import { SessionService } from "@/gen/factory/v1/session_service_pb"
import { WorkflowService } from "@/gen/factory/v1/workflow_service_pb"
import { share } from "./share"

const transport = createConnectTransport({
  baseUrl: location.origin,
  useBinaryFormat: true,
})
export const session = createClient(SessionService, transport)
export const runs = createClient(RunService, transport)
export const workflows = createClient(WorkflowService, transport)

const RETRY = 500

/**
 * Shows what a stream sends until the function returned is called. A stream starts with the whole state, so one that is
 * cut is opened again and nothing is missed. `cut` says whether to try again.
 */
export function follow<T>(
  open: (options: CallOptions) => AsyncIterable<T>,
  show: (now: T) => void,
  cut: (why: ConnectError | undefined) => boolean
) {
  const page = new AbortController()
  const { signal } = page
  const run = async () => {
    let last: { value: T } | undefined
    while (!signal.aborted) {
      let why: ConnectError | undefined
      try {
        for await (const now of open({ signal })) {
          last = { value: last ? share(last.value, now) : now }
          show(last.value)
        }
      } catch (error) {
        why = ConnectError.from(error)
      }
      if (signal.aborted || !cut(why)) return
      await new Promise((again) => setTimeout(again, RETRY))
    }
  }
  void run()
  return () => page.abort()
}

export const isGone = (why: ConnectError | undefined) =>
  why?.code === Code.NotFound

/** Sends what the developer did. A refusal is shown as the server wrote it, and gives nothing. */
export async function send<T>(call: Promise<T>): Promise<T | undefined> {
  try {
    return await call
  } catch (error) {
    const why = ConnectError.from(error)
    // Answered in another tab: this page is about to show it.
    if (why.code !== Code.AlreadyExists) toast.error(why.rawMessage)
    return undefined
  }
}
