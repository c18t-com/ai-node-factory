---
paths:
  - "prototype/**"
---

# Prototype: work against the dev server

- Starting the dev server without asking is allowed here. Use a visible terminal named `prototype dev`, and reuse it when it is already running:
  `mise exec -- npm run dev -- --host 127.0.0.1 --port 5199 --strictPort` from `prototype/`.
- After each visual change, look at the running page and fix what is off before moving on. Do not wait for the end.
- Keep the user's data: they work on `http://127.0.0.1:5199`. Run trials on `http://localhost:5199`, which has its own storage.
