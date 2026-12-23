import type { BoothStatus } from "@/components/ui/dj-booth-agent"
import { DeckLetter } from "@/components/ui/dj-booth-view"

type Letter = (typeof DeckLetter)[keyof typeof DeckLetter]

type AgentStep = { action: string; args: unknown[] }

type Planned = { deck: Letter; bar: number; text: string; steps: (status: BoothStatus) => AgentStep[] }

const step = (action: string, ...args: unknown[]): AgentStep => ({ action, args })
const other = (deck: Letter): Letter => (deck === DeckLetter.a ? DeckLetter.b : DeckLetter.a)

function exactPitch(status: BoothStatus, from: Letter, to: Letter) {
  const playing = status[from].bpm
  const bpm = status[to].bpm
  if (!playing || !bpm) return 0
  const tempo = playing * (1 + status[from].pitch / 100)
  return Math.round((tempo / bpm - 1) * 10000) / 100
}

const shown = (plan: readonly Planned[]) =>
  step(
    "plan",
    plan.map((item) => ({ at: `${item.deck}:${String(item.bar)}`, text: item.text })),
  )

function blend(from: Letter, to: Letter, start: number, record: string): Planned[] {
  const on = (bar: number) => `${from}:${String(bar)}`
  return [
    {
      deck: from,
      bar: start - 12,
      text: `Load ${to}, lows out`,
      steps: () => [step("load", to, record), step("move", `${to} fader`, 0), step("move", `${to} low`, 0)],
    },
    {
      deck: from,
      bar: start - 10,
      text: `Cue ${to}, pitch close`,
      steps: (status) => [step("cue", to, true), step("setPitch", to, exactPitch(status, from, to) * 0.6)],
    },
    { deck: from, bar: start - 2, text: `Drop ${to} on ${on(start)}`, steps: () => [step("start", to, on(start))] },
    {
      deck: from,
      bar: start + 2,
      text: `Match ${to}'s tempo`,
      steps: (status) => [step("setPitch", to, exactPitch(status, from, to))],
    },
    {
      deck: from,
      bar: start + 3,
      text: `Line up the kicks, ${to} up`,
      steps: (status) => {
        const ahead = status.drift === null ? 0 : to === DeckLetter.b ? status.drift : -status.drift
        const fix = Math.abs(ahead) > 0.01 ? [step("nudge", to, Math.round(-ahead * 1000) / 1000)] : []
        return [...fix, step("move", `${to} fader`, 1, 4, on(start + 4))]
      },
    },
    {
      deck: from,
      bar: start + 7,
      text: "Swap the lows",
      steps: () => [
        step("move", `${from} low`, 0, 0.02, on(start + 8)),
        step("move", `${to} low`, 0.5, 0.02, on(start + 8)),
        step("cue", to, false),
      ],
    },
    {
      deck: from,
      bar: start + 9,
      text: `Filter ${from} out`,
      steps: () => [step("move", `${from} filter`, 0.82, 4, on(start + 10))],
    },
    {
      deck: from,
      bar: start + 12,
      text: `${from} down`,
      steps: () => [step("move", `${from} fader`, 0, 3, on(start + 13))],
    },
    {
      deck: to,
      bar: 17,
      text: `Stop ${from}`,
      steps: () => [step("stop", from), step("move", `${from} filter`, 0.5), step("move", `${from} low`, 0.5)],
    },
  ]
}

/**
 * A set as an agent plays it, through the booth's actions only: the first record from bar 41, then a blend into the
 * other deck every time the record on air reaches bar 49, back and forth. `next` reads the booth and says which steps
 * are due, ahead of time, each with the bar it lands on, one move at a time so each reads the booth after the last.
 */
function createAgentMix(records: Record<Letter, string>) {
  let plan: Planned[] = []
  let leading: Letter = DeckLetter.a
  let begun = false

  return {
    next(status: BoothStatus): AgentStep[] {
      if (!begun) {
        begun = true
        plan = blend("A", "B", 49, records.B)
        return [
          shown(plan),
          step("load", "A", records.A),
          step("move", "A fader", 1),
          step("move", "crossfader", 0.5),
          step("start", "A", "now", 41),
        ]
      }
      const head = plan[0]
      const deck = head ? status[head.deck] : null
      if (!head || !deck?.playing || deck.bar === null || deck.bar < head.bar) return []
      plan = plan.slice(1)
      if (plan.length === 0) {
        leading = other(leading)
        plan = blend(leading, other(leading), 49, records[other(leading)])
        return [...head.steps(status), shown(plan)]
      }
      return head.steps(status)
    },
  }
}

export { createAgentMix }
export type { AgentStep, Letter }
