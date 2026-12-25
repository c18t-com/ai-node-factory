import { ChevronDown, Plus, X } from "lucide-react"
import { useId, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"

const bare =
  "w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"

/** Settings that belong together: a title, then rows in one box. */
export function Group({
  title,
  hint,
  children,
}: {
  title?: string
  hint?: string
  children: ReactNode
}) {
  return (
    <section className="space-y-2">
      {title && <h3 className="px-1 text-sm font-medium">{title}</h3>}
      <div className="divide-y overflow-hidden rounded-xl border bg-card">
        {children}
      </div>
      {hint && (
        <p className="px-1 text-xs leading-relaxed text-pretty text-muted-foreground">
          {hint}
        </p>
      )}
    </section>
  )
}

/** Label on the left, control on the right. */
export function Row({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: (id: string) => ReactNode
}) {
  const id = useId()
  return (
    <div className="flex min-h-11 items-center gap-3 py-1.5 pr-2 pl-3">
      <label htmlFor={id} className="flex-1 text-sm">
        {label}
        {hint && (
          <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
            {hint}
          </span>
        )}
      </label>
      {children(id)}
    </div>
  )
}

/** The list takes an empty text for no choice at all. */
const keyOf = (value: unknown) => `=${String(value)}`

export function Choice<T extends string | number | boolean>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value?: T
  options: [T, string][]
  onChange: (v: T) => void
}) {
  return (
    <Row label={label}>
      {(id) => (
        <Select
          value={value === undefined ? "" : keyOf(value)}
          onValueChange={(v) => {
            const chosen = options.find(([option]) => keyOf(option) === v)
            if (chosen) onChange(chosen[0])
          }}
        >
          <SelectTrigger
            id={id}
            className="max-w-[70%] border-transparent bg-transparent px-2 text-muted-foreground shadow-none hover:bg-accent hover:text-foreground *:data-[slot=select-value]:block *:data-[slot=select-value]:truncate dark:bg-transparent dark:hover:bg-accent"
          >
            <SelectValue placeholder="Choose" />
          </SelectTrigger>
          <SelectContent align="end">
            {options.map(([v, text]) => (
              <SelectItem key={keyOf(v)} value={keyOf(v)}>
                {text}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </Row>
  )
}

export function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string
  hint?: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <Row label={label} hint={hint}>
      {(id) => (
        <Switch
          id={id}
          className="mr-1"
          checked={checked}
          onCheckedChange={onChange}
        />
      )}
    </Row>
  )
}

export function Entry({
  label,
  className,
  ...props
}: { label: string } & React.ComponentProps<"input">) {
  return (
    <Row label={label}>
      {(id) => (
        <input
          id={id}
          className={cn(
            bare,
            "h-8 w-32 rounded-md bg-muted px-2.5 focus-visible:ring-2 focus-visible:ring-ring",
            className
          )}
          {...props}
        />
      )}
    </Row>
  )
}

/** Free text filling its box, which grows with it. */
export function Text({
  label,
  className,
  ...props
}: { label: string } & React.ComponentProps<"textarea">) {
  return (
    <textarea
      aria-label={label}
      className={cn(
        bare,
        "block field-sizing-content resize-none px-3 py-2.5 leading-relaxed focus-visible:bg-accent/40",
        className
      )}
      {...props}
    />
  )
}

export function Add({
  children,
  onClick,
}: {
  children: ReactNode
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className="flex h-10 w-full cursor-pointer items-center gap-2 px-3 text-sm text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent"
    >
      <Plus className="size-4" />
      {children}
    </button>
  )
}

/** A list of short texts, one per row. */
export function Lines({
  title,
  hint,
  values = [],
  add,
  placeholder,
  mono,
  onChange,
  onStep,
}: {
  title: string
  hint?: string
  values?: string[]
  add: string
  placeholder: string
  mono?: boolean
  onChange: (values: string[]) => void
  /** Same as onChange, for adding and removing: undo goes back one step at a time. */
  onStep: (values: string[]) => void
}) {
  return (
    <Group title={title} hint={hint}>
      {values.map((v, i) => (
        <div
          key={i}
          className="flex h-10 items-center pr-1.5 focus-within:bg-accent/40"
        >
          <input
            aria-label={`${title}, ${i + 1}`}
            autoFocus={v === ""}
            className={cn(
              bare,
              "h-full min-w-0 flex-1 px-3",
              mono && "font-mono text-[13px]"
            )}
            value={v}
            placeholder={placeholder}
            onChange={(e) =>
              onChange(values.map((x, n) => (n === i ? e.target.value : x)))
            }
          />
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            aria-label={`Remove ${v || "this line"}`}
            onClick={() => onStep(values.filter((_, n) => n !== i))}
          >
            <X />
          </Button>
        </div>
      ))}
      <Add onClick={() => onStep([...values, ""])}>{add}</Add>
    </Group>
  )
}

/** A row that unfolds to be edited. */
export function Item({
  title,
  detail,
  aside,
  open,
  onToggle,
  children,
}: {
  title: string
  detail: ReactNode
  aside?: ReactNode
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <div className={cn("transition-colors", open && "bg-accent/30")}>
      <button
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left outline-none hover:bg-accent/60 focus-visible:bg-accent"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{title}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {detail}
          </span>
        </span>
        {aside}
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform duration-300",
            open && "rotate-180"
          )}
        />
      </button>
      <div
        inert={!open}
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0"
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="divide-y border-t">{children}</div>
        </div>
      </div>
    </div>
  )
}
