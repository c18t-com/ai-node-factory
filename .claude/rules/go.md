---
paths:
  - "server/**/*.go"
  - "server/go.mod"
---

# Go: clear, short, and idiomatic for the version in use

Sources: [Code Review Comments](https://go.dev/wiki/CodeReviewComments), [Google's Go best practices](https://google.github.io/styleguide/go/best-practices), [release notes](https://go.dev/doc/devel/release). `mise run lint` checks the format, golangci-lint and `go fix`.

## Write for the version in `go.mod`

- Use what the language and the standard library offer today instead of older habits: `for i := range n`, `min`, `max`, `slices`, `maps`, `cmp.Or`, `errors.AsType[T]`, `new(value)`, `wg.Go`. `go fix ./...` finds most of them.
- Look in the standard library before writing a helper or adding a module.

## Shape

- Handle the error first and return, so that the normal path stays on the left, without `else`.
- A function does one thing at one level of detail. A file holds one subject.
- Package names are short and say what the package provides, never `util`, `common` or `helpers`. Callers read `run.Next`, not `run.NextRunStep`.
- Short names for a short scope, full words for a wide one. Initials keep one case: `ID`, `URL`.
- Define an interface where it is used, once there is a real need for it: no interface with a single implementation. Return concrete types.
- Pass what a function needs as arguments, the clock included. No mutable global, no work in `init`.
- Comment what is exported and what surprises; the comment starts with the name it describes.

## Errors

- Never ignore an error in silence. Handle it once: return it or log it, not both.
- Wrap it with what was being done, `%w` last: `fmt.Errorf("read workflow %s: %w", id, err)`. Lowercase, no final period, no "failed to".
- Test errors with `errors.Is` and `errors.AsType`, never on their text. Turn them into ConnectRPC codes only in the handlers.
- `panic` is for programming mistakes only.

## Concurrency

- Write synchronous functions; the caller decides to start a goroutine.
- Every goroutine has a visible end: a context, a closed channel or a `WaitGroup`.
- `context.Context` is the first argument, and is never kept in a struct.
- A mutex sits next to the fields it protects, and is not held during a network call or a wait.

## Tests

- Test through what callers use, with the real code: temporary folders, the real program, the fake Claude. No mock of our own packages.
- Table tests with `t.Run` when the cases differ only by their data. Helpers call `t.Helper()`. A failure says what was given, obtained and expected.
- Test time with `testing/synctest`, not with real waits. Tests run with `-race`.
