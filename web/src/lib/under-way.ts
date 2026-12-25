let count = 0

/** Marks the page with `data-moving` until what is under way ends, for the tests to wait for exactly that. */
export function underWay<T>(way: Promise<T>) {
  count++
  document.documentElement.dataset.moving = ""
  const end = () => {
    // Once React has drawn the outcome, which may move something else.
    setTimeout(() => {
      if (--count === 0) delete document.documentElement.dataset.moving
    })
  }
  way.then(end, end)
  return way
}
