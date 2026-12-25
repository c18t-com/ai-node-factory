---
paths:
  - "web/**/*.{ts,tsx}"
---

# React: small pure components that show the state of the server

Sources: [Rules of React](https://react.dev/reference/rules), [You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect), [Choosing the State Structure](https://react.dev/learn/choosing-the-state-structure). `mise run lint` checks the rules of hooks and of purity: fix the code, never silence them.

## Components

- A component does one thing and is named after it. Split it when a part has its own state or its own reason to change, not because of its length alone.
- Rendering is pure: same props and state, same result. Never change props, state or a value already given to JSX.
- Pass `children` or another component rather than piling up options and booleans.
- Handle every case of a server message, including empty, loading and failed. Lists use the identifier of the item as `key`, never its index when the order can change.
- Use the components of `components/ui` and the platform (`<dialog>`, `<form>`, `<button>`) before writing one.

## State

- Keep as little as possible. What can be derived for display from props or state is computed while rendering, never copied into another state. Business rules are not derived here: the server sends them.
- No states that can contradict each other: one `status`, not `isLoading` and `isError`. For a selection, keep the identifier, not the object.
- State lives in the closest component that needs it. zustand holds what the streams send and what several screens share. A component reads only the part it shows, through a selector, with `useShallow` when it returns a new object or array.
- To start afresh for another item, change the `key`.

## Effects and events

- An effect only keeps something outside React in step: a stream, a browser listener, a library. It cleans up after itself.
- What follows a click or a key press goes in its handler. No effect to compute a value, to react to an event or to chain states.
- Send forms with an action and `useActionState`. Show the expected result at once with `useOptimistic` when the server takes time to answer; its answer wins.
- `useEffectEvent` reads the latest value inside an effect. Never leave a dependency out.

## Speed

- React Compiler keeps what has not changed: no `useMemo`, `useCallback` or `memo` by hand, except when a measure shows the need or an effect depends on the value. The build fails on a component it cannot read: move the cause out of the component, such as a `for await` loop on a stream.
- When a screen is slow, first put state lower, split components and read less from the store.
- `useDeferredValue` or `startTransition` for a heavy display, so that typing stays smooth.

## TypeScript

- Take the types from the generated messages. No `any`, no `as` to silence an error, no `!` on what can be missing.
- Separate cases by their `case` field in a `switch`, so that a new one is noticed.

## Tests

- Test what the person sees and does: find elements by role and label, not by class or test identifier. Playwright on the real program first; Vitest for a component with many cases.
