---
name: start
description: Opens the page of AI Node Factory, where the developer draws workflows and starts them, and waits for what they ask there.
disable-model-invocation: true
---

The developer now works in the page, not in the terminal.

1. Call `open_page` of ai-node-factory.
2. Call `listen`, and do exactly what it answers.
3. Each time you have done what it asked, call `listen` again.

`listen` may wait for hours. When it tells you to end your turn, do it with a few words to say that you wait for the page: its answer wakes you up, as a message from the plugin.

If you have no `open_page` tool, start nothing by other means: tell the developer that AI Node Factory needs Claude Code 2.1.336 or later, with its mods allowed.
