import { Check, Eye, Flag, Hand, Pencil, Terminal, X } from "lucide-react"
import { Tooltip } from "radix-ui"
import type { CSSProperties, ReactNode } from "react"
import { palette } from "./kinds"

const tone = (name: string, at = 0) =>
  ({ "--tone": `var(--${name})`, "--at": `${at}s` }) as CSSProperties

function Box(p: {
  x: number
  y: number
  w: number
  h?: number
  name?: string
  at?: number
}) {
  return (
    <rect
      x={p.x}
      y={p.y}
      width={p.w}
      height={p.h ?? 24}
      rx={6}
      fill="var(--card)"
      stroke="var(--line)"
      strokeWidth={1.5}
      className={p.name && "demo-hit"}
      style={p.name ? tone(p.name, p.at) : undefined}
    />
  )
}

/** A link, and the dot that travels along it. */
function Way({ d, name, at }: { d: string; name?: string; at?: number }) {
  return (
    <>
      <path d={d} fill="none" stroke="var(--line)" strokeWidth={1.5} />
      {name && (
        <circle
          r={3.5}
          fill={`var(--${name})`}
          className="demo-go"
          style={{ ...tone(name, at), offsetPath: `path("${d}")` }}
        />
      )}
    </>
  )
}

const Pop = (p: {
  icon: typeof Check
  x: number
  y: number
  name: string
  at?: number
}) => (
  <p.icon
    x={p.x}
    y={p.y}
    width={14}
    height={14}
    stroke={`var(--${p.name})`}
    strokeWidth={2.5}
    className="demo-pop"
    style={tone(p.name, p.at)}
  />
)

/** Three paths leave a box. */
const left = "M136 48 C136 72 60 60 60 84"
const middle = "M136 48 L136 84"
const right = "M136 48 C136 72 212 60 212 84"

const about: Partial<
  Record<
    keyof typeof palette,
    { text: string; settings: string[]; scene: ReactNode }
  >
> = {
  step: {
    text: "Claude does one piece of work: it reads your files, edits them and runs commands, then goes on.",
    settings: [
      "Instructions",
      "Files and commands allowed",
      "Model and skills",
    ],
    scene: (
      <>
        <Way d="M136 0 L136 46" name="work" />
        <Way d="M136 82 L136 128" name="work" at={2.6} />
        <Box x={76} y={46} w={120} h={36} name="work" />
        <Pop icon={Eye} x={96} y={57} name="work" />
        <Pop icon={Pencil} x={129} y={57} name="you" at={0.35} />
        <Pop icon={Terminal} x={162} y={57} name="check" at={0.7} />
      </>
    ),
  },
  decision: {
    text: "Claude reads the request and picks the path that fits. When it is not sure, it asks you.",
    settings: [
      "Paths and their conditions",
      "How sure it must be",
      "What it looks at",
    ],
    scene: (
      <>
        <Way d={left} name="decision" />
        <Way d={middle} name="you" at={2.6} />
        <Way d={right} name="decision" at={1.3} />
        <Box x={86} y={20} w={100} h={28} />
        <Box x={28} y={84} w={64} name="decision" />
        <Box x={104} y={84} w={64} name="you" at={2.6} />
        <Box x={180} y={84} w={64} name="decision" at={1.3} />
        <Pop icon={Check} x={53} y={89} name="decision" />
        <Pop icon={Hand} x={129} y={89} name="you" at={2.6} />
        <Pop icon={Check} x={205} y={89} name="decision" at={1.3} />
      </>
    ),
  },
  check: {
    text: "Runs your commands. All good goes one way, a failure goes the other, often back to Claude.",
    settings: [
      "One or several commands",
      "Number of attempts",
      "What to do after the last one",
    ],
    scene: (
      <>
        <Way d={left} name="done" at={2} />
        <Way d={right} name="destructive" />
        <Box x={81} y={20} w={110} h={28} />
        <text
          x={136}
          y={38}
          textAnchor="middle"
          fontSize={11}
          fill="var(--foreground)"
          className="font-mono"
        >
          npm test
        </text>
        <Box x={28} y={84} w={64} name="done" at={2} />
        <Box x={180} y={84} w={64} name="destructive" />
        <Pop icon={Check} x={53} y={89} name="done" at={2} />
        <Pop icon={X} x={205} y={89} name="destructive" />
      </>
    ),
  },
  approval: {
    text: "Everything stops until you have looked and said yes. You can also ask for changes.",
    settings: ["What is shown to you", "A list to tick first", "The message"],
    scene: (
      <>
        <Way d="M136 0 L136 46" name="work" />
        <Way d="M136 82 L136 128" name="done" at={2.4} />
        <Box x={76} y={46} w={120} h={36} name="you" />
        <Pop icon={Hand} x={112} y={57} name="you" />
        <Pop icon={Check} x={146} y={57} name="done" at={1.3} />
      </>
    ),
  },
  workflow: {
    text: "Starts another of your workflows, waits for its result if you want it, then goes on.",
    settings: ["Which workflow", "The request it receives", "Wait or go on"],
    scene: (
      <>
        <rect
          x={132}
          y={10}
          width={112}
          height={108}
          rx={10}
          fill="none"
          stroke="var(--line)"
          strokeDasharray="4 4"
        />
        <Way d="M92 56 C120 56 120 28 156 28" name="nested" />
        <Way d="M188 40 L188 52" />
        <Way d="M188 76 L188 88" />
        <Way d="M156 100 C120 100 120 72 92 72" name="done" at={2.2} />
        <Box x={20} y={48} w={72} h={32} name="done" at={2.2} />
        <Box x={156} y={16} w={64} name="nested" />
        <Box x={156} y={52} w={64} name="nested" at={0.5} />
        <Box x={156} y={88} w={64} name="nested" at={1} />
        <Pop icon={Check} x={49} y={57} name="done" at={2.2} />
      </>
    ),
  },
  group: {
    text: "Keeps steps together under one name. Fold it to see a single block, unfold it to work inside.",
    settings: ["Its name", "The steps you drop in it"],
    scene: (
      <>
        <rect
          x={76}
          y={8}
          width={120}
          height={112}
          rx={10}
          fill="none"
          stroke="var(--line)"
          strokeDasharray="4 4"
        />
        <Way d="M136 42 L136 52" />
        <Way d="M136 76 L136 86" />
        <Box x={100} y={18} w={72} name="work" />
        <Box x={100} y={52} w={72} name="check" at={0.4} />
        <Box x={100} y={86} w={72} name="you" at={0.8} />
      </>
    ),
  },
  end: {
    text: "The workflow is finished here. Claude tells you what was done.",
    settings: ["The final report"],
    scene: (
      <>
        <Way d="M136 0 L136 46" name="done" />
        <Box x={100} y={46} w={72} h={36} name="done" />
        <Pop icon={Flag} x={129} y={57} name="done" />
      </>
    ),
  },
}

/** Explains a kind of step beside its button, with a small animated scene. */
export function About({
  kind,
  children,
}: {
  kind: keyof typeof palette
  children: ReactNode
}) {
  const info = about[kind]
  if (!info) return children
  const { icon: Icon, label, tint } = palette[kind]
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side="right"
          align="start"
          sideOffset={14}
          collisionPadding={12}
          aria-label={info.text}
          className="z-50 w-68 origin-(--radix-tooltip-content-transform-origin) animate-in overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-2xl duration-250 ease-out zoom-in-95 fade-in slide-in-from-left-3"
        >
          <svg
            viewBox="0 0 272 128"
            aria-hidden
            className="block w-full border-b bg-canvas [--line:color-mix(in_oklch,var(--muted-foreground)_45%,var(--canvas))]"
          >
            {info.scene}
          </svg>
          <div className="space-y-2.5 p-3.5">
            <div className="flex items-center gap-2">
              <span
                className={`grid size-6 place-items-center rounded-md ${tint}`}
              >
                <Icon className="size-3.5" />
              </span>
              <h3 className="text-sm font-medium">{label}</h3>
            </div>
            <p className="text-[13px] leading-5 text-muted-foreground">
              {info.text}
            </p>
            <div className="text-xs">
              <h4 className="pb-1 font-medium">You can set</h4>
              <ul className="space-y-0.5 text-muted-foreground">
                {info.settings.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
          </div>
          <p className="border-t px-3.5 py-2 text-xs text-muted-foreground">
            Drag it onto the canvas, or click to add it
          </p>
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}
