## 1. Show the links of a step

- [x] 1.1 In `e2e/editor.spec.ts`, write the failing tests `workflow-editor: Links of the selected step`, `workflow-editor: Links of several steps`, `workflow-editor: Step inside a folded group` and `workflow-editor: Selection left`, which read the highlight that each link shows
- [x] 1.2 Highlight the links whose source or target is selected, or is a folded group with a selected step, with the color that a link pointed at already has, flowing along the link and faded in and out in 200 ms, without showing the actions of these links; the four tests pass
  - `workflow-editor`: Show the links of a step

## 2. Highlighted links in front

- [x] 2.1 Write the failing tests `workflow-editor: Pointed at under another link`, `workflow-editor: Step selected under another link`, `workflow-editor: Pointed at over the links of the selected step` and `workflow-editor: Card kept in front`, on workflows whose links cross, by asking the page what is on top at the crossing
- [x] 2.2 Draw the highlighted links above the others and the link under the pointer above all, below the cards; the four tests pass
  - `workflow-editor`: Highlighted links in front
- [x] 2.3 Check that dropping a step on a link, moving the end of a link and the actions of a link still work, and that a clicked link stays in front

## 3. Check the whole

- [x] 3.1 Look at the result in light and dark themes, with a folded group and with reduced motion
- [x] 3.2 Compare the speed tests on the workflow of 105 steps before and after, and report the numbers
- [x] 3.3 `mise run check` passes
