import { useEffect, useSyncExternalStore } from "react"
import { Theme } from "@/gen/factory/v1/session_service_pb"
import { useArrangement } from "@/lib/session"

const system = matchMedia("(prefers-color-scheme: dark)")
const watchSystem = (tell: () => void) => {
  system.addEventListener("change", tell)
  return () => system.removeEventListener("change", tell)
}

/** The theme of the system, until the developer chooses one. */
export function useDark() {
  const theme = useArrangement()?.theme ?? Theme.UNSPECIFIED
  const dark = useSyncExternalStore(watchSystem, () => system.matches)
  return theme === Theme.UNSPECIFIED ? dark : theme === Theme.DARK
}

export function useTheme() {
  const dark = useDark()
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark)
  }, [dark])
}
