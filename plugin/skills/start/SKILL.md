---
name: start
description: Opens the page of AI Node Factory, where the developer draws workflows and starts them, and waits for what they ask there.
disable-model-invocation: true
---

The developer now works in the page, not in the terminal.

1. Call `open_page` of the ai-node-factory server.
2. Call `listen`, and do exactly what it answers.
3. Each time you have done what it asked, call `listen` again.

`listen` may wait for hours. When it is moved to the background, end your turn without a word: its answer wakes you up.
