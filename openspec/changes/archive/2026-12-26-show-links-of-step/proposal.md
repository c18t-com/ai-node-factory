## Why

In the editor, clicking a step opens its settings but leaves its links in the same grey as all the others: on a workflow whose links cross, nobody can tell where the step comes from and where it leads. Pointing at a link does color it, but a link that lies under others stays hidden by them until it is clicked.

## What Changes

- Selecting a step highlights the links that arrive at it and those that leave it, in the color already used for a link that is pointed at. With several steps selected, the links of each of them are highlighted. When a selected step is inside a folded group, the links of the group are highlighted. The highlight flows along the link in the direction it leads for as long as it is shown, and fades away with the selection. With reduced motion it is a still line.
- A highlighted link is drawn above the links that are not. The link under the pointer is above all the others, including the links of the selected step.
- The highlight never covers the cards of the steps.

Out of scope: the map of a run, which has its own colors for the path followed, and the whole path from the start to the end. The actions of a link (insert, remove) still appear only on the link that is pointed at or selected, not on every link of the selected step.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `workflow-editor`: two requirements added, "Show the links of a step" and "Highlighted links in front". No existing requirement is modified or removed.

## Impact

- `web/src/components/workflow-screen.tsx`: which links are highlighted, and their order.
- `web/src/components/flow/link.tsx` and `flow/graph.ts`: the color of a highlighted link.
- `web/src/index.css`: keeps every link behind the cards.
- `e2e/editor.spec.ts`: one test for each scenario.
- No change to the server, to the messages it exchanges with the page or to saved workflows: selecting and pointing only concern the drawing.
