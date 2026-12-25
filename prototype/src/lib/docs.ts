/** A file Claude wrote for the user to read, with everything said about it. */
export type Message = {
  from: "you" | "claude"
  text: string
  /** the version Claude wrote with this message */
  version?: number
}
export type Doc = {
  path: string
  /** the step that wrote it */
  node: string
  versions: string[]
  /** how many versions the user has opened */
  seen: number
  /** already shown in an approval */
  asked?: boolean
  talk: Message[]
  thinking?: boolean
}

export const isNew = (d: Doc) => d.seen < d.versions.length

export function formatOf(path: string): "markdown" | "html" | "image" | "text" {
  if (/\.(md|markdown|mdx)$/i.test(path)) return "markdown"
  if (/\.html?$/i.test(path)) return "html"
  if (/\.svg$/i.test(path)) return "image"
  return "text"
}

/** Lines of a version that the previous one did not have, counted from 1. */
export function changedLines(before: string, after: string): Set<number> {
  const known = new Set(before.split("\n"))
  return new Set(
    after
      .split("\n")
      .flatMap((line, i) => (line.trim() && !known.has(line) ? [i + 1] : []))
  )
}

const escape = (s: string) =>
  s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)

const sampleHtml = (request: string) => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<style>
  body { margin: 0; font: 15px/1.5 system-ui, sans-serif; color: #1c1f26; background: #f5f6f8; }
  main { max-width: 440px; margin: 40px auto; padding: 28px; background: #fff; border-radius: 14px; box-shadow: 0 10px 30px -18px #0006; }
  h1 { font-size: 20px; margin: 0 0 18px; }
  div { display: flex; justify-content: space-between; padding: 9px 0; border-bottom: 1px solid #e8eaee; }
  .total { font-weight: 650; border: 0; font-size: 17px; }
  button { width: 100%; margin-top: 16px; padding: 12px; border: 0; border-radius: 9px; background: #2257d6; color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
  p { color: #596072; }
</style>
<title>${escape(request)}</title>
<main>
  <h1>Your order</h1>
  <div><span>Ceramic mug, 2</span><span>€24.00</span></div>
  <div><span>Linen towel</span><span>€18.00</span></div>
  <div class="total"><span>Total</span><span>€42.00</span></div>
  <button onclick="this.textContent = 'Order placed'">Place the order</button>
</main>
</html>
`

const sampleMarkdown = (request: string) => `# ${request}

What will be built, and what will not. Read the rules first: they decide everything else.

## Rules

- The change applies to signed-in customers only.
- An order in progress keeps the price it started with.
- Nothing is removed from the current checkout.

## Scenarios

| Given | When | Then |
| --- | --- | --- |
| A signed-in customer | They open the checkout | They see the new line |
| A visitor | They open the checkout | Nothing changes |
| An order in progress | The rule changes | The price stays the same |

## Work to do

- [x] Read the current checkout
- [ ] Add the rule and its tests
- [ ] Show it on the page

\`\`\`ts
export function total(cart: Cart, customer?: Customer) {
  return customer ? apply(rules, cart) : cart.total
}
\`\`\`

> To decide later: should past orders show the change as well?
`

/** Simulated content of a new file. */
export function sample(path: string, request: string) {
  const format = formatOf(path)
  if (format === "html") return sampleHtml(request)
  if (format === "markdown") return sampleMarkdown(request)
  if (format === "image")
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 120"><rect x="10" y="40" width="110" height="40" rx="8" fill="#2257d6"/><path d="M120 60h80" stroke="#8a90a0" stroke-width="3"/><rect x="200" y="40" width="110" height="40" rx="8" fill="#1f9d63"/></svg>`
  return `${request}\n`
}

export const writeDoc = (
  docs: Doc[],
  node: string,
  path: string,
  content: string
): Doc[] => {
  const old = docs.find((d) => d.path === path)
  if (!old)
    return [...docs, { path, node, versions: [content], seen: 0, talk: [] }]
  // Written again by a later visit: the user must look again.
  return docs.map((d) =>
    d === old
      ? { ...d, node, asked: false, versions: [...d.versions, content] }
      : d
  )
}

const isQuestion = (s: string) =>
  /\?\s*$/.test(s) || /^(what|why|how|who|when|is|are|does|can)\b/i.test(s)

function rewrite(path: string, content: string, wish: string) {
  switch (formatOf(path)) {
    case "html":
      return content.replace("</main>", `  <p>${escape(wish)}</p>\n</main>`)
    case "markdown":
      return content.includes("\n## Scenarios")
        ? content.replace("\n## Scenarios", `- ${wish}\n\n## Scenarios`)
        : `${content}\n- ${wish}\n`
    default:
      return `${content}${wish}\n`
  }
}

/** Simulated answer of Claude about a file: thinks for a beat, then answers or changes it. */
export function work(d: Doc): Doc {
  const last = d.talk.at(-1)
  if (last?.from !== "you") return d
  if (!d.thinking) return { ...d, thinking: true }
  if (isQuestion(last.text))
    return {
      ...d,
      thinking: false,
      talk: [
        ...d.talk,
        {
          from: "claude",
          text: "I followed what the code does today. Nothing changed in the file: tell me if you want something else.",
        },
      ],
    }
  const versions = [
    ...d.versions,
    rewrite(d.path, d.versions.at(-1)!, last.text),
  ]
  return {
    ...d,
    thinking: false,
    versions,
    talk: [
      ...d.talk,
      {
        from: "claude",
        text: "Done, I changed the file.",
        version: versions.length,
      },
    ],
  }
}
