## 1. Texts of Claude laid out

- [x] 1.1 Write the failing tests `run-view: Message in Markdown`, `run-view: Question in Markdown`, `run-view: Report in Markdown`, `run-view: Line breaks kept`, `run-view: Words of the developer`, `run-view: Script and image in a message` and `workflow-assistant: Answer in Markdown`
- [x] 1.2 Take the component that lays out Markdown out of `document-view.tsx`, and use it for the messages, the requests, the report and the conversation of the editor, at the size of the text of the thread; the seven tests pass
  - `run-view`: Texts of Claude laid out
  - `workflow-assistant`: Answers of Claude laid out

## 2. Answered commands

- [x] 2.1 Write the failing tests `run-view: Command accepted`, `run-view: Accepted command opened`, `run-view: Command refused` and `run-view: Said what to do instead`
- [x] 2.2 Keep the command and the answer in the entry of the thread, on the server, and show them on one line that opens with the keyboard as well as the mouse; the four tests pass
  - `run-view`: Answered command in one line

## 3. Check the whole

- [x] 3.1 Look at the result in light and dark themes, on a narrow thread, and at the opening and closing of a command with and without reduced motion
- [x] 3.2 Open a run made before this change and check that it is still readable
- [x] 3.3 Compare the speed tests of a run with 500 actions before and after, and report the numbers
- [x] 3.4 `mise run check` passes
