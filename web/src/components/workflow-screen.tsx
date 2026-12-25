import { ReactFlow, ReactFlowProvider } from "@xyflow/react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import type { WatchWorkflowResponse } from "@/gen/factory/v1/workflow_service_pb"
import { to } from "@/lib/address"
import { follow, isGone, workflows } from "@/lib/server"
import { groupNodes, links, stepNodes } from "./flow/graph"
import { Obstacles } from "./flow/link"
import { markZoom } from "./flow/find"
import { MIN_ZOOM, Zoom } from "./flow/zoom"
import { Notice, TopBar } from "./frame"
import { Dots, edgeTypes, nodeTypes } from "./run-map"

function useWorkflow(id: string) {
  const [view, setView] = useState<WatchWorkflowResponse>()
  const [gone, setGone] = useState(false)
  useEffect(
    () =>
      follow(
        (options) => workflows.watchWorkflow({ id }, options),
        setView,
        (why) => {
          setGone(isGone(why))
          return !isGone(why)
        }
      ),
    [id]
  )
  return { view, gone }
}

export function WorkflowScreen({ id }: { id: string }) {
  const { view, gone } = useWorkflow(id)
  if (gone)
    return (
      <>
        <TopBar>
          <h1 className="text-sm font-medium">Workflow</h1>
        </TopBar>
        <Notice>
          <p>This workflow no longer exists.</p>
          <Button asChild variant="outline">
            <a {...to({ name: "workflows" })}>See the others</a>
          </Button>
        </Notice>
      </>
    )
  const { workflow, drawing, problems = [] } = view ?? {}
  return (
    <>
      <TopBar>
        <h1 className="truncate text-sm font-medium">{workflow?.name}</h1>
      </TopBar>
      <main className="relative min-h-0 flex-1">
        {workflow && drawing && (
          <ReactFlowProvider>
            <Obstacles>
              <ReactFlow
                aria-label="Steps of the workflow"
                nodes={[
                  ...groupNodes(workflow, drawing, () => ({})),
                  ...stepNodes(workflow, drawing, (s) => ({
                    problems: problems
                      .filter((p) => p.stepId === s.id)
                      .map((p) => p.text),
                  })),
                ]}
                edges={links(drawing)}
                onlyRenderVisibleElements
                fitView
                fitViewOptions={{ maxZoom: 0.9 }}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                minZoom={MIN_ZOOM}
                maxZoom={1.4}
                onMove={markZoom}
                panOnScroll
              >
                <Dots />
                <Zoom maxZoom={1.4} />
              </ReactFlow>
            </Obstacles>
          </ReactFlowProvider>
        )}
      </main>
    </>
  )
}
