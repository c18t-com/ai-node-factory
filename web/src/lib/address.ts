import type { MouseEvent } from "react"
import { create } from "zustand"

export type Page =
  | { name: "home" }
  | { name: "workflows" }
  | { name: "workflow"; id: string }
  | { name: "run"; id: string; file?: string }

export function read(path: string, search: string): Page {
  const [first, id] = path.split("/").filter(Boolean).map(decodeURIComponent)
  if (first === "runs" && id)
    return {
      name: "run",
      id,
      file: new URLSearchParams(search).get("file") ?? undefined,
    }
  if (first === "workflows")
    return id ? { name: "workflow", id } : { name: "workflows" }
  return { name: "home" }
}

export function address(page: Page) {
  switch (page.name) {
    case "home":
      return "/"
    case "workflows":
      return "/workflows"
    case "workflow":
      return `/workflows/${encodeURIComponent(page.id)}`
    case "run":
      return `/runs/${encodeURIComponent(page.id)}${page.file ? `?file=${encodeURIComponent(page.file)}` : ""}`
  }
}

export const usePage = create<{ page: Page }>(() => ({
  page: read(location.pathname, location.search),
}))

window.addEventListener("popstate", () =>
  usePage.setState({ page: read(location.pathname, location.search) })
)

export function go(page: Page) {
  const to = address(page)
  if (to === location.pathname + location.search) return
  history.pushState(null, "", to)
  usePage.setState({ page })
}

/** What makes a link open a screen without loading the page again. */
export const to = (page: Page) => ({
  href: address(page),
  onClick: (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    go(page)
  },
})
