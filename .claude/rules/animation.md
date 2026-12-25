---
paths:
  - "web/**"
  - "prototype/**"
---

# Animation: nothing appears, moves or disappears at once

- Animate every element of the interface whose state changes: opening and closing, adding and removing, moving, folding, selecting, changing page, changing color or state. Closing and removing count as much as opening and adding.
- An animation shows where a thing comes from or goes to. Keep it short (100 to 400 ms), and let the click respond at once: nothing waits for an animation to end.
- Animate `opacity` and `transform`, which stay smooth on the largest workflow. On the canvas, React Flow already uses `transform` to place the steps: animate the opacity of a step, or the content inside it, and keep its links attached while it moves.
- For panels, lists and pages, use `<ViewTransition>`, stable since React 19.3, with a `startTransition` around the change. On the canvas, use CSS.
- What follows the hand (drag, zoom, resize, typing) follows it exactly, without a transition.
- Honor `prefers-reduced-motion`: replace movements with a fade or nothing.
- Reuse the durations and curves already in the project, and look at each new animation running, in both directions, before calling it done.
