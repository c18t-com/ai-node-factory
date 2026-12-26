import type { MessageInitShape } from "@bufbuild/protobuf"
import { createStore } from "zustand"
import type { EditSchema } from "@/gen/factory/v1/edit_pb"
import type { ClaudeStep, Step, Workflow } from "@/gen/factory/v1/workflow_pb"
import type {
  EditWorkflowResponse,
  WatchWorkflowResponse,
} from "@/gen/factory/v1/workflow_service_pb"
import { underWay } from "./under-way"
import { follow, isGone, send, workflows } from "./server"

type Change = NonNullable<MessageInitShape<typeof EditSchema>["change"]>

/** What the developer has just typed, shown until the server has it. */
type Typed = {
  field: string
  apply: (w: Workflow) => Workflow
  /** The version of the workflow that has it. */
  version?: number
}

type State = {
  gone: boolean
  view?: WatchWorkflowResponse
  /** The one of the server, with what is being typed. */
  workflow?: Workflow
  typed: Typed[]
}

/** A workflow open in the editor. The server makes every change, the page only asks for it. */
export function openWorkflow(id: string) {
  const store = createStore<State>(() => ({ gone: false, typed: [] }))
  const update = (change: Partial<State>) => {
    const { view, typed } = { ...store.getState(), ...change }
    const waiting = typed.filter(
      (t) => t.version === undefined || t.version > (view?.version ?? 0)
    )
    store.setState({
      ...change,
      typed: waiting,
      workflow:
        view?.workflow && waiting.reduce((w, t) => t.apply(w), view.workflow),
    })
  }

  let last: Promise<unknown> = Promise.resolve()
  /** One call after the other, so that changes are made in the order in which they were asked. */
  const inTurn = <T>(call: () => Promise<T>) => {
    const next = last.then(() => send(call()))
    last = next
    return next
  }

  /** Changes of the same gesture are undone together. */
  async function edit(
    change: Change,
    gesture = "",
    typed?: Typed
  ): Promise<EditWorkflowResponse | undefined> {
    if (typed)
      update({
        typed: [
          ...store.getState().typed.filter((t) => t.field !== typed.field),
          typed,
        ],
      })
    const done = await inTurn(() =>
      workflows.editWorkflow({ id, edit: { change }, gesture })
    )
    if (typed) {
      const version = done?.version ?? 0
      update({
        typed: store
          .getState()
          .typed.map((t) => (t === typed ? { ...t, version } : t)),
      })
    }
    return done
  }

  /** Waits until the page shows a version. */
  const shown = (version: number) =>
    new Promise<void>((done) => {
      const isShown = (s: State) => s.gone || (s.view?.version ?? 0) >= version
      if (isShown(store.getState())) return done()
      const stop = store.subscribe((s) => {
        if (!isShown(s)) return
        stop()
        done()
      })
    })

  return {
    id,
    store,
    edit: (...asked: Parameters<typeof edit>) => {
      const done = edit(...asked)
      void underWay(done.then((d) => d && shown(d.version)))
      return done
    },
    follow: () =>
      follow(
        (options) => workflows.watchWorkflow({ id }, options),
        (view) => update({ view }),
        (why) => {
          store.setState({ gone: isGone(why) })
          return !isGone(why)
        }
      ),
    shown,
    rename: (name: string, gesture: string) =>
      edit({ case: "rename", value: { name } }, gesture, {
        field: "name",
        apply: (w) => ({ ...w, name }),
      }),
    renameGroup: (group: string, name: string, gesture: string) =>
      edit({ case: "setGroup", value: { id: group, name } }, gesture, {
        field: group,
        apply: (w) => ({
          ...w,
          groups: w.groups.map((g) => (g.id === group ? { ...g, name } : g)),
        }),
      }),
    setStep: (step: Step, gesture: string) =>
      edit({ case: "setStep", value: step }, gesture, {
        field: step.id,
        apply: (w) => ({
          ...w,
          steps: w.steps.map((s) =>
            s.id === step.id ? { ...step, position: s.position } : s
          ),
        }),
      }),
    setSettings: (settings: ClaudeStep, gesture: string) =>
      edit({ case: "setSettings", value: settings }, gesture, {
        field: "settings",
        apply: (w) => ({ ...w, settings }),
      }),
    link: (from: string, output: string, to: string, gesture = "") =>
      edit({ case: "link", value: { from, output, to } }, gesture),
    undo: () => inTurn(() => workflows.undoEdit({ id })),
    redo: () => inTurn(() => workflows.redoEdit({ id })),
    /** Tells Claude how the workflow should be, once it has what was typed before. */
    tell: (text: string, step = "") =>
      inTurn(() => workflows.sendMessage({ workflow: id, text, step })),
    sendAgain: () => inTurn(() => workflows.sendAgain({ workflow: id })),
  }
}
export type Editor = ReturnType<typeof openWorkflow>

/** Names a gesture, for the changes to undo together. */
export const newGesture = () => crypto.randomUUID()
