---
paths:
  - "web/**"
  - "prototype/**"
---

# Performance: no lag the user can feel

- The goal is not speed records, only an interface that never freezes. Do not add complexity for a gain nobody notices.
- Every click shows a response at once (under 100 ms). When the result takes longer, show that it is on its way.
- Moving, scrolling, dragging and typing stay smooth (about 16 ms per frame), including on the largest workflow of the prototype.
- Measure before and after on that workflow for any change to the canvas, the store or what is saved. Report the numbers.
- Draw only what is on screen, and never do work on the whole workflow for each step or link that is drawn.
