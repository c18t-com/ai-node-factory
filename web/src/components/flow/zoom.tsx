import {
  ControlButton,
  Controls,
  useReactFlow,
  useViewport,
} from "@xyflow/react"
import { Maximize, Minus, Plus } from "lucide-react"
import { useRef } from "react"
import { underWay } from "@/lib/under-way"

export const MIN_ZOOM = 0.05
const DURATION = 250

/** The zoom buttons of the canvas. The built-in ones jump, with no way to animate them. */
export function Zoom({
  maxZoom,
  onFitView,
}: {
  maxZoom: number
  onFitView?: () => void
}) {
  const flow = useReactFlow()
  const { zoom } = useViewport()
  const last = useRef({ zoom: 1, at: -DURATION })
  const duration = () =>
    matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : DURATION
  const zoomBy = (factor: number) => {
    const now = performance.now()
    // Quick clicks add up, even before the previous animation ends.
    const from =
      now - last.current.at < DURATION ? last.current.zoom : flow.getZoom()
    const to = Math.min(Math.max(from * factor, MIN_ZOOM), maxZoom)
    last.current = { zoom: to, at: now }
    void underWay(flow.zoomTo(to, { duration: duration() }))
  }
  return (
    <Controls
      showZoom={false}
      showFitView={false}
      showInteractive={false}
      position="bottom-left"
    >
      <ControlButton
        aria-label="Zoom in"
        title="Zoom in"
        disabled={zoom >= maxZoom}
        onClick={() => zoomBy(1.2)}
      >
        <Plus className="fill-none!" />
      </ControlButton>
      <ControlButton
        aria-label="Zoom out"
        title="Zoom out"
        disabled={zoom <= MIN_ZOOM}
        onClick={() => zoomBy(1 / 1.2)}
      >
        <Minus className="fill-none!" />
      </ControlButton>
      <ControlButton
        aria-label="See everything"
        title="See everything"
        onClick={() => {
          onFitView?.()
          void underWay(flow.fitView({ duration: duration() * 2 }))
        }}
      >
        <Maximize className="fill-none!" />
      </ControlButton>
    </Controls>
  )
}
