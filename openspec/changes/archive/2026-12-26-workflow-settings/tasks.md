## 1. Settings in the workflow

- [x] 1.1 Write the failing Go tests, one per scenario
  - `workflow-steps`: Settings of the workflow
  - `workflow-assistant`: Workflow settings changed by Claude
- [x] 1.2 Add the settings to the proto, with an explicit value for each default, and check that the files saved before give the same steps
- [x] 1.3 Work out what each step uses in one function of `server/workflow`, used by the start of a run, the commands to accept, the problems and what the page shows; the tests of 1.1 pass

## 2. Settings in the editor

- [x] 2.1 Write the failing browser tests, one per scenario
  - `workflow-editor`: Panel of the workflow settings
  - `workflow-editor`: What a step follows
- [x] 2.2 Build the panel as in the chosen proposal A, with the fields shared with the step; opening, closing and each change of value are animated; the tests of 2.1 pass

## 3. Check the whole

- [x] 3.1 Look at both panels on screen, light and dark, wide and narrow, and with reduced motion
- [x] 3.2 Measure the canvas before and after on the largest workflow
- [x] 3.3 Say in `README.md` where to set the options of every step
- [x] 3.4 `mise run check` passes
