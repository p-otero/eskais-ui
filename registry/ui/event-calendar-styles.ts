import type { Tone } from "@/lib/tone"

/** A block or a bar: its tone's soft fill, text and edge. */
const softTone: Record<Tone, string> = {
  neutral: "border-neutral-border bg-neutral-soft text-neutral-soft-foreground",
  info: "border-info-border bg-info-soft text-info-soft-foreground",
  success: "border-success-border bg-success-soft text-success-soft-foreground",
  warning: "border-warning-border bg-warning-soft text-warning-soft-foreground",
  destructive: "border-destructive-border bg-destructive-soft text-destructive-soft-foreground",
  violet: "border-violet-border bg-violet-soft text-violet-soft-foreground",
}

/** A row's dot. */
const dotTone: Record<Tone, string> = {
  neutral: "before:bg-muted-foreground",
  info: "before:bg-info",
  success: "before:bg-success",
  warning: "before:bg-warning",
  destructive: "before:bg-destructive",
  violet: "before:bg-violet",
}

const eventTone = (tone: Tone | undefined): Tone => tone ?? "info"

const blockClassName =
  "flex flex-col items-start overflow-hidden rounded-(--calendar-block-radius) border px-(--calendar-block-inset) py-(--calendar-block-pad) text-start text-caption leading-(--calendar-line)"

const rowClassName =
  "flex h-(--calendar-row) w-full min-w-0 items-center gap-inline rounded-(--calendar-row-radius) px-inline text-start text-caption before:size-1.5 before:shrink-0 before:rounded-full"

const barClassName =
  "flex h-(--calendar-row) items-center gap-inline rounded-(--calendar-row-radius) border px-inline text-start text-caption font-medium"

const titleClassName = "max-w-full truncate font-medium"
const timeClassName = "max-w-full shrink-0 truncate tabular-nums opacity-85"

/** In a block of one line, which wraps: a time that doesn't fit beside the title goes out of sight. */
const lineTimeClassName = `flex min-h-full items-center ${timeClassName}`

/** What follows the pointer, and where it would land. */
const liftedClassName =
  "pointer-events-none absolute top-0 left-0 z-20 shadow-floating ring-2 ring-primary will-change-transform [contain:layout] data-refused:ring-destructive"
const landingClassName =
  "pointer-events-none absolute top-0 left-0 rounded-(--calendar-block-radius) bg-primary/8 ring-2 ring-primary/40 ring-inset will-change-transform data-refused:bg-destructive/8 data-refused:ring-destructive/60"

export {
  barClassName,
  blockClassName,
  dotTone,
  eventTone,
  landingClassName,
  liftedClassName,
  lineTimeClassName,
  rowClassName,
  softTone,
  timeClassName,
  titleClassName,
}
