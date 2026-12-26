import Markdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import { cn } from "@/lib/utils"

/** Renders Markdown. HTML inside it is shown as text, never run. */
export const Prose = ({
  text,
  className,
  components,
}: {
  text: string
  className: string
  components?: Components
}) => (
  <div className={cn("prose-any", className)}>
    <Markdown
      remarkPlugins={[remarkGfm]}
      components={{
        a: ({ href, children }) => (
          <a href={href} target="_blank" rel="noreferrer">
            {children}
          </a>
        ),
        ...components,
      }}
    >
      {text}
    </Markdown>
  </div>
)

/** A text of Claude in a conversation. Its images are never loaded. */
export const Words = ({
  text,
  className,
}: {
  text: string
  className?: string
}) => (
  <Prose
    text={text}
    className={cn("prose-words", className)}
    components={{ img: ({ alt }) => alt }}
  />
)

/** The same on a single line, or inside a button. */
export const InlineWords = ({ text }: { text: string }) => (
  <span className="prose-any prose-inline">
    <Markdown allowedElements={["code", "strong", "em"]} unwrapDisallowed>
      {text}
    </Markdown>
  </span>
)
