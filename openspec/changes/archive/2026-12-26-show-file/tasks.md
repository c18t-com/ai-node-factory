## 1. Show a file

- [x] 1.1 Write the failing tests: `run-view: File shown during a step` in the browser; `run-view: Shown file changed`, `run-view: Change asked on a shown file`, `run-view: Claude knows how to show a file`, `run-view: File outside the project` and `run-view: File missing or too large` in Go
- [x] 1.2 Add the tool `show_file`, name it in the rules of each step, and keep a new version of every file shown in the run when Claude changes it; the six tests pass
  - `run-view`: File shown by Claude
- [x] 1.3 Say in `README.md` how to ask for a document

## 2. Check the whole

- [x] 2.1 Show a Markdown file, a web page and an image in the real program, and look at them
- [x] 2.2 `mise run check` passes
