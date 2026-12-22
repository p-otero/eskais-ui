"use client"

import type { VirtualItem } from "@ui-sdk/core"
import type { usePrimitive } from "@ui-sdk/react/primitive"
import { memo, useCallback, useSyncExternalStore, type CSSProperties, type ReactNode } from "react"

import { ansiCssColor, type AnsiSpan, type AnsiStyle } from "@/lib/ansi"
import type { Tone } from "@/lib/tone"
import type { logViewer } from "@/components/ui/log-viewer-primitive"
import type { LogLine } from "@/components/ui/log-viewer-store"
import { cn, cssVars } from "@/lib/utils"

type LogViewerApi = ReturnType<typeof usePrimitive<typeof logViewer>>["api"]

/** How a source shows: its name in the filter and on its lines, and the colour of its dot. */
type LogSource = {
  id: string
  label?: string
  /** A CSS colour for its dot; by default one of six soft hues in turn, each 3:1 on the log in both modes. */
  color?: string
  /** A tone's solid colour instead. */
  tone?: Tone
}

const toneColors: Record<Tone, string> = {
  neutral: "var(--muted-foreground)",
  info: "var(--info)",
  success: "var(--success)",
  warning: "var(--warning)",
  destructive: "var(--destructive)",
  violet: "var(--violet)",
}

type SourceStyle = { label: string; color: string }

const sourceHues = [250, 160, 310, 75, 205, 350]

// Spec: the lightness follows muted-foreground (0.43 light, 0.76 dark) to about 0.58 and 0.74: 3:1 on the log's
// fill and the page in both modes, softer than the chart colours.
const sourceColor = (position: number) =>
  `oklch(from var(--muted-foreground) calc(l * 0.5 + 0.36) 0.1 ${String(sourceHues[position % sourceHues.length])})`

function sourceStyles(order: readonly string[], configured: readonly LogSource[]) {
  const byId = new Map(configured.map((source) => [source.id, source]))
  const styles = new Map<string, SourceStyle>()
  order.forEach((id, position) => {
    const source = byId.get(id)
    const color = source?.color ?? (source?.tone ? toneColors[source.tone] : sourceColor(position))
    styles.set(id, { label: source?.label ?? id, color })
  })
  return styles
}

const timeFormats = new Map<string, Intl.DateTimeFormat>()

function timeFormatFor(locale: string | undefined) {
  const key = locale ?? ""
  let format = timeFormats.get(key)
  if (!format) {
    format = new Intl.DateTimeFormat(locale, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      fractionalSecondDigits: 3,
      hourCycle: "h23",
    })
    timeFormats.set(key, format)
  }
  return format
}

// Perf: a line remounts each time it scrolls back into view, so its time is formatted once per format.
const formattedTimes = new WeakMap<LogLine, { format: Intl.DateTimeFormat; text: string; iso: string }>()

function timeOf(line: LogLine, time: number, format: Intl.DateTimeFormat) {
  const known = formattedTimes.get(line)
  if (known && known.format === format) return known
  const formatted = { format, text: format.format(time), iso: new Date(time).toISOString() }
  formattedTimes.set(line, formatted)
  return formatted
}

type SpanLook = { className?: string; style?: CSSProperties }

// Perf: runs share style objects across lines, so each look is computed once.
const looks = new WeakMap<AnsiStyle, SpanLook>()

function spanStyle(style: AnsiStyle): SpanLook {
  const known = looks.get(style)
  if (known) return known
  const look = lookOf(style)
  looks.set(style, look)
  return look
}

function solidInverseColors(fg: string | undefined, bg: string | undefined): CSSProperties {
  return { backgroundColor: fg ?? "var(--foreground)", color: bg ? "var(--foreground)" : "var(--muted)" }
}

function tintedBackgroundColors(fg: string | undefined, bg: string | undefined): CSSProperties {
  const css: CSSProperties = {}
  if (fg) css.color = fg
  if (bg) css.backgroundColor = `color-mix(in oklab, ${bg} 22%, transparent)`
  return css
}

function lookOf(style: AnsiStyle): SpanLook {
  const fg = style.fg === undefined ? undefined : ansiCssColor(style.fg)
  const bg = style.bg === undefined ? undefined : ansiCssColor(style.bg)
  const css = style.inverse ? solidInverseColors(fg, bg) : tintedBackgroundColors(fg, bg)
  const className = cn(
    style.bold && "font-semibold",
    style.dim && !fg && "text-muted-foreground",
    style.italic && "italic",
    style.underline && "underline",
    style.strike && "line-through",
  )
  return { className: className || undefined, style: Object.keys(css).length > 0 ? css : undefined }
}

function matchRanges(text: string, query: string) {
  const needle = query.trim().toLowerCase()
  if (needle === "") return []
  const haystack = text.toLowerCase()
  const ranges: [from: number, toExclusive: number][] = []
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) {
    ranges.push([at, at + needle.length])
  }
  return ranges
}

const markClassName = "rounded-xs bg-warning-soft text-warning-soft-foreground"

/** What a line's text shows: its level alone (the default), every ANSI colour as written, or plain text. */
export const LogHighlight = { levels: "levels", full: "full", none: "none" } as const
export type LogHighlight = (typeof LogHighlight)[keyof typeof LogHighlight]

export const LogLevelTone = { quiet: "quiet", warn: "warn", error: "error" } as const
export type LogLevelTone = (typeof LogLevelTone)[keyof typeof LogLevelTone]

const levelTones: Record<string, LogLevelTone> = {
  trace: "quiet",
  debug: "quiet",
  warn: "warn",
  warning: "warn",
  err: "error",
  error: "error",
  fatal: "error",
  panic: "error",
  crit: "error",
  critical: "error",
}

const levelClassNames: Record<LogLevelTone, string | undefined> = {
  quiet: undefined,
  warn: "font-medium text-warning",
  error: "font-medium text-destructive",
}

// Spec: a level reads as one when it's in capitals (WARN, ERROR:) or in brackets ([warn]), near the line's start.
const upperLevel = /(?<![\w-])(TRACE|DEBUG|WARN(?:ING)?|ERR(?:OR)?|FATAL|PANIC|CRIT(?:ICAL)?)(?![\w-])/
const bracketLevel = /\[(trace|debug|warn(?:ing)?|err(?:or)?|fatal|panic|crit(?:ical)?)\]/i
const LEVEL_SEARCH_LENGTH = 64

type LevelMark = { from: number; to: number; tone: LogLevelTone }

function levelMark(text: string): LevelMark | undefined {
  const head = text.slice(0, LEVEL_SEARCH_LENGTH)
  const upper = upperLevel.exec(head)
  const bracket = bracketLevel.exec(head)
  const found = upper && (!bracket || upper.index <= bracket.index) ? upper : bracket
  if (!found) return undefined
  const word = found[1]!.toLowerCase()
  const tone = levelTones[word]
  return tone ? { from: found.index, to: found.index + found[0].length, tone } : undefined
}

function lineTone(line: LogLine, error: boolean, mark: LevelMark | undefined): LogLevelTone | undefined {
  const level = line.level === undefined ? undefined : levelTones[line.level.toLowerCase()]
  if (error) return "error"
  return level ?? mark?.tone
}

type Segment = { text: string; className?: string; style?: CSSProperties }

// Perf: a line's segments depend on its text, mode and error state, not the search, so they're built once a mode.
const segmentCache = new WeakMap<LogLine, { key: string; segments: readonly Segment[]; quiet: boolean }>()

function plainLook(style: AnsiStyle): SpanLook {
  const className = cn(
    style.bold && "font-semibold",
    style.italic && "italic",
    style.underline && "underline",
    style.strike && "line-through",
  )
  return className ? { className } : {}
}

function lineSegments(line: LogLine, highlight: LogHighlight, error: boolean) {
  const key = `${highlight}:${error ? "e" : ""}`
  const known = segmentCache.get(line)
  if (known && known.key === key) return known
  const spans: readonly AnsiSpan[] = line.spans ?? [{ text: line.text }]
  const segments: Segment[] = []
  const push = (segment: Segment) => {
    const last = segments.at(-1)
    if (last && !last.className && !last.style && !segment.className && !segment.style) last.text += segment.text
    else if (segment.text !== "") segments.push(segment)
  }
  const mark = highlight === LogHighlight.levels ? levelMark(line.text) : undefined
  const tone = highlight === LogHighlight.levels ? lineTone(line, error, mark) : undefined
  const markClass = mark && tone !== LogLevelTone.quiet ? levelClassNames[mark.tone] : undefined
  let offset = 0
  for (const span of spans) {
    const look = !span.style
      ? {}
      : highlight === LogHighlight.full
        ? spanStyle(span.style)
        : highlight === LogHighlight.levels
          ? plainLook(span.style)
          : {}
    const end = offset + span.text.length
    const cuts = markClass && mark ? [mark.from, mark.to].filter((at) => at > offset && at < end) : []
    let at = offset
    for (const cut of [...cuts, end]) {
      const inMark = markClass !== undefined && mark !== undefined && at >= mark.from && at < mark.to
      push({
        text: span.text.slice(at - offset, cut - offset),
        className: inMark ? cn(look.className, markClass) : look.className,
        style: look.style,
      })
      at = cut
    }
    offset = end
  }
  const built = { key, segments, quiet: tone === LogLevelTone.quiet }
  segmentCache.set(line, built)
  return built
}

function LineText({ segments, text, query }: { segments: readonly Segment[]; text: string; query: string }) {
  const ranges = matchRanges(text, query)
  const only = segments.length === 1 ? segments[0] : undefined
  if (ranges.length === 0 && (segments.length === 0 || (only && !only.className && !only.style))) return text
  const pieces: ReactNode[] = []
  let offset = 0
  segments.forEach((segment, segmentIndex) => {
    const { className, style } = segment
    const end = offset + segment.text.length
    const cuts = ranges.filter(([from, to]) => from < end && to > offset)
    const parts: ReactNode[] = []
    let at = offset
    for (const [from, to] of cuts) {
      const start = Math.max(from, offset)
      const stop = Math.min(to, end)
      if (start > at) parts.push(segment.text.slice(at - offset, start - offset))
      parts.push(
        <mark key={start} className={markClassName}>
          {segment.text.slice(start - offset, stop - offset)}
        </mark>,
      )
      at = stop
    }
    if (at < end) parts.push(segment.text.slice(at - offset))
    offset = end
    pieces.push(
      className || style ? (
        // oxlint-disable-next-line react/no-array-index-key -- a line's runs have no identity but their order
        <span key={segmentIndex} className={className} style={style}>
          {parts}
        </span>
      ) : (
        // oxlint-disable-next-line react/no-array-index-key -- a line's runs have no identity but their order
        <span key={segmentIndex}>{parts}</span>
      ),
    )
  })
  return pieces
}

type LogRowProps = {
  line: LogLine
  /** Its position, only while lines wrap: wrapped rows are measured one by one. */
  position: number | undefined
  source: SourceStyle | undefined
  error: boolean
  current: boolean
  wrap: boolean
  /** Formats the line's time; without it, the time isn't shown. */
  timeFormat: Intl.DateTimeFormat | undefined
  query: string
  highlight: LogHighlight
  measure: LogViewerApi["measure"] | undefined
}

// Perf: rows sit in flow inside their run, so lines leaving above move the run, not every row.
const LogRow = memo(function LogRow({
  line,
  position,
  source,
  error,
  current,
  wrap,
  timeFormat,
  query,
  highlight,
  measure,
}: LogRowProps) {
  const { segments, quiet } = lineSegments(line, highlight, error)
  const time = timeFormat && line.time !== undefined ? timeOf(line, line.time, timeFormat) : undefined
  const ref = useCallback(
    (el: HTMLDivElement | null) => (el && measure && position !== undefined ? measure(position, el) : undefined),
    [measure, position],
  )
  return (
    <div
      ref={measure ? ref : undefined}
      data-slot="log-viewer-line"
      data-index={position}
      data-line-id={line.id}
      data-level={line.level}
      data-error={error ? "" : undefined}
      data-current={current ? "" : undefined}
      className="flex gap-items border-s-2 border-transparent px-inset-item data-error:border-destructive-border data-error:bg-(--log-error-fill) data-current:border-destructive data-current:bg-destructive-soft data-[level=warn]:border-warning-border"
    >
      {time && (
        <time data-slot="log-viewer-time" dateTime={time.iso} className="shrink-0 text-muted-foreground tabular-nums">
          {time.text}
        </time>
      )}
      {source && (
        <span
          data-slot="log-viewer-source"
          style={cssVars({ "--log-source": source.color })}
          className="flex w-(--log-source-width) shrink-0 items-center gap-inline truncate text-muted-foreground before:size-2 before:shrink-0 before:rounded-full before:bg-(--log-source)"
        >
          {source.label}
        </span>
      )}
      <span
        data-slot="log-viewer-text"
        className={cn(
          "min-w-0",
          wrap ? "flex-1 whitespace-pre-wrap wrap-anywhere" : "whitespace-pre",
          quiet && "text-muted-foreground",
        )}
      >
        <LineText segments={segments} text={line.text} query={query} />
      </span>
    </div>
  )
})

const noItems: VirtualItem[] = []

function consecutiveRuns(items: readonly VirtualItem[]) {
  const runs: VirtualItem[][] = []
  for (const item of items) {
    const run = runs.at(-1)
    const last = run?.at(-1)
    if (run && last && last.index + 1 === item.index) run.push(item)
    else runs.push([item])
  }
  return runs
}

type LogRowsProps = {
  api: LogViewerApi
  sources: Map<string, SourceStyle>
  wrap: boolean
  timestamps: boolean
  locale: string | undefined
  query: string
  highlight: LogHighlight
  currentError: number | null
}

// Perf: subscribes to the virtualizer itself, so scrolling renders this list, not the viewer.
const LogRows = memo(function LogRows({
  api,
  sources,
  wrap,
  timestamps,
  locale,
  query,
  highlight,
  currentError,
}: LogRowsProps) {
  const items = useSyncExternalStore(api.subscribeRows, api.rows, () => noItems)
  // Perf: made with the rows, before the first line arrives: a page's first Intl formatter loads the locale's data,
  // which takes a few ms.
  const format = timestamps ? timeFormatFor(locale) : undefined
  const measure = wrap ? api.measure : undefined
  const bindRows = useCallback(
    (el: HTMLDivElement | null) => {
      api.bindRows(el)
    },
    [api],
  )
  return (
    <div ref={bindRows} data-slot="log-viewer-rows" className="relative min-w-full">
      {consecutiveRuns(items).map((run, runIndex) => (
        <div
          // oxlint-disable-next-line react/no-array-index-key -- a run is the rows in view, or a kept row apart: its place is its identity
          key={runIndex}
          style={{ transform: `translateY(${String(run[0]?.start ?? 0)}px)` }}
          className={cn("absolute start-0 top-0", wrap ? "w-full" : "w-max min-w-full")}
        >
          {run.map((item) => {
            const line = api.line(Number(item.key))
            if (!line) return null
            return (
              <LogRow
                key={item.key}
                line={line}
                position={wrap ? item.index : undefined}
                source={line.source === undefined ? undefined : sources.get(line.source)}
                error={api.isError(line)}
                current={line.id === currentError}
                wrap={wrap}
                timeFormat={format}
                query={query}
                highlight={highlight}
                measure={measure}
              />
            )
          })}
        </div>
      ))}
    </div>
  )
})
export { LogRows, sourceStyles }
export type { LogSource, LogViewerApi, SourceStyle }
