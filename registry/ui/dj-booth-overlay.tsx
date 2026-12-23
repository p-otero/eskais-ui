import type { PlanItem } from "@/components/ui/dj-booth-primitive"
import type { BoothLegends } from "@/components/ui/dj-booth-stage"
import type { DeckId } from "@/components/ui/dj-booth-view"
import { boothGlassClassName } from "@/components/ui/dj-booth-floating"
import { useBoothValue, type ValuesStore } from "@/components/ui/use-dj-booth"
import { cn } from "@/lib/utils"

const shownBefore = 1
const shownAhead = 3

const keptScheduled = 24
const forgetAfterSeconds = 30

const sameCue = (one: PlanItem, other: PlanItem) =>
  one.deck === other.deck && one.bar === other.bar && one.beat === other.beat

const byTime = (one: PlanItem, other: PlanItem) =>
  one.time === null || other.time === null ? 0 : one.time - other.time

function keepScheduled(moves: readonly PlanItem[], now: number) {
  const fresh = moves.filter((move) => move.time === null || move.time > now - forgetAfterSeconds)
  const unique = fresh.filter(
    (move, index) => fresh.findLastIndex((other) => sameCue(other, move) && other.text === move.text) === index,
  )
  return unique.toSorted(byTime).slice(-keptScheduled)
}

// Spec: the plan shows what is set on the bar clock; where the agent named a moment itself, its words stand for the
// moves set on that bar.
const mergePlans = (named: readonly PlanItem[], scheduled: readonly PlanItem[]) =>
  [...named, ...scheduled.filter((move) => !named.some((item) => sameCue(item, move)))].toSorted(byTime)

const planBarsOf = (plan: readonly PlanItem[]): Record<DeckId, number[]> => ({
  a: plan.filter((item) => item.deck === "a").map((item) => item.bar),
  b: plan.filter((item) => item.deck === "b").map((item) => item.bar),
})

const isDone = (item: PlanItem, bars: Record<DeckId, number>) => bars[item.deck] > item.bar

/**
 * The agent's plan, under the bar over the stage: the move it's on next lit, the one before it dimmed and a few
 * after it.
 */
function DjBoothPlan({
  plan,
  values,
  legends,
  planLabel,
}: {
  plan: readonly PlanItem[]
  values: ValuesStore
  legends: BoothLegends
  planLabel: string
}) {
  const current = { a: useBoothValue(values, "a.bar"), b: useBoothValue(values, "b.bar") }
  const next = plan.findIndex((item) => !isDone(item, current))
  const from = next === -1 ? plan.length : next
  const shown = plan.slice(Math.max(0, from - shownBefore), from + shownAhead)
  if (shown.length === 0) return null
  return (
    <div data-slot="dj-booth-plan" className="flex min-w-0 flex-wrap items-center gap-inline">
      <span aria-hidden="true" className="text-meta tracking-meta text-muted-foreground uppercase">
        {planLabel}
      </span>
      <ol aria-label={planLabel} className="flex min-w-0 flex-wrap items-center gap-inline">
        {shown.map((item) => {
          const done = isDone(item, current)
          return (
            <li
              key={`${item.deck}:${String(item.bar)}.${String(item.beat)}:${item.text}`}
              data-done={done ? "" : undefined}
              data-next={item === plan[next] ? "" : undefined}
              className={cn(
                "flex items-center gap-inline rounded-full px-inset-chip py-inset-chip text-caption text-foreground data-done:opacity-60 data-next:border-primary data-next:bg-primary data-next:text-primary-foreground",
                boothGlassClassName,
              )}
            >
              <span className="font-mono opacity-70">{`${legends.decks[item.deck]}:${String(item.bar)}`}</span>
              <span>{item.text}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** What the agent says and does, as subtitles: its last line on glass, the one before it quieter above. */
function DjBoothSubtitles({ lines }: { lines: readonly string[] }) {
  return (
    <div
      data-slot="dj-booth-subtitles"
      aria-live="polite"
      className="flex flex-col items-center gap-inline text-center"
    >
      {lines.map((line, index) => {
        const latest = index === lines.length - 1
        return (
          <p
            key={`${String(index)}:${line}`}
            data-latest={latest ? "" : undefined}
            className={cn(
              "max-w-prose rounded-control px-inset-item py-inline text-caption text-muted-foreground data-latest:text-body-sm data-latest:text-foreground",
              latest && boothGlassClassName,
            )}
          >
            {line}
          </p>
        )
      })}
    </div>
  )
}

export { DjBoothPlan, DjBoothSubtitles, keepScheduled, mergePlans, planBarsOf }
