/**
 * One server for the whole computer, one page per Claude session.
 * The skill opens the page with ?session=<id>&folder=<name>. Without them, this is the demo.
 */
const query = new URLSearchParams(globalThis.location?.search ?? "")
export const session = query.get("session") ?? ""
export const folder = query.get("folder")?.trim() || "storefront"

/** Tells, now and at each change, whether another session has a page open on this folder. */
export function watchSessions(tell: (shared: boolean) => void) {
  const prefix = `session/${encodeURIComponent(folder)}/`
  const mine = prefix + session
  const channel = new BroadcastChannel(prefix)
  let closed = false
  let release = () => {}
  const check = async () => {
    const { held = [] } = await navigator.locks.query()
    if (!closed)
      tell(held.some((l) => l.name?.startsWith(prefix) && l.name !== mine))
  }
  // The browser drops the lock with the page, even after a crash.
  void navigator.locks.request(mine, { mode: "shared" }, () => {
    if (closed) return
    channel.postMessage("open")
    void check()
    return new Promise<void>((resolve) => (release = resolve))
  })
  // A page says goodbye just before its lock is dropped.
  channel.onmessage = () => setTimeout(() => void check(), 500)
  const leave = () => channel.postMessage("closed")
  window.addEventListener("pagehide", leave)
  return () => {
    closed = true
    window.removeEventListener("pagehide", leave)
    channel.close()
    release()
  }
}
