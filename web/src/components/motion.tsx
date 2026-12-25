import { ViewTransition, type ReactNode } from "react"

/** What is added, removed or moved in a list or on the page. The change must come from a deferred value. */
export const Moving = ({ children }: { children: ReactNode }) => (
  <ViewTransition enter="comes" exit="leaves" update="none" default="auto">
    {children}
  </ViewTransition>
)
