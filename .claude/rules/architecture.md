---
paths:
  - "web/**"
  - "server/**"
  - "proto/**"
  - "openspec/**"
---

# Architecture: the page only reflects the server

- All the logic lives in the Go server, never in the page. The server decides, checks, computes and saves; the page shows what it receives and sends back what the developer did.
- If the page needs to know something (is this workflow complete, can this run start, which step comes next, why is this refused), the server sends the answer. The page never works it out again, not even "just for display".
- The page keeps only what concerns the drawing and is worth nothing once closed: zoom, selection, open panels, text being typed, a drag in progress. The result of a gesture is sent to the server, which has the last word.
- The page and the server talk through ConnectRPC only. The `.proto` files are the single definition of what they exchange: Go and TypeScript types are generated from them, never written by hand on either side, and generated files are never edited.
- Rules are therefore tested in Go. Tests in a browser check that the page shows and sends the right thing.
