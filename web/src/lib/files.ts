export type Format = "markdown" | "html" | "image" | "text"

/** How a file is shown, from the end of its name. */
export function formatOf(path: string): Format {
  if (/\.(md|markdown|mdx)$/i.test(path)) return "markdown"
  if (/\.html?$/i.test(path)) return "html"
  if (imageType(path)) return "image"
  return "text"
}

export function imageType(path: string) {
  const end = path.split(".").at(-1)?.toLowerCase() ?? ""
  return {
    svg: "image/svg+xml",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
  }[end]
}

export const nameOf = (path: string) => path.split("/").at(-1) ?? path
