import type { PopoverController } from "@ui-sdk/react/popover"
import { KeyboardIcon } from "lucide-react"
import type { ReactNode } from "react"

import type { DjBoothConsoleLabels } from "@/components/ui/dj-booth-console"
import { djBoothKeys, KeyAction, type KeyMove } from "@/components/ui/dj-booth-keys"
import type { BoothLegends } from "@/components/ui/dj-booth-stage"
import { deckIds, MasterControl, type DeckId } from "@/components/ui/dj-booth-view"
import { Kbd } from "@/components/ui/kbd"
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { useKeyLetters } from "@/components/ui/use-dj-booth-keys"

/** The shortcut list's button and title, and when the keys work. */
type DjBoothShortcutLabels = { shortcuts: string; shortcutsHint: string }

const djBoothShortcutLabels: DjBoothShortcutLabels = {
  shortcuts: "Keyboard shortcuts",
  shortcutsHint: "They work while the booth has focus: click it, or tab into it.",
}

const codeOf = (matches: (move: KeyMove) => boolean) => djBoothKeys.find(({ move }) => matches(move))?.code ?? ""

const stepCode = (control: string, up: boolean) =>
  codeOf((move) => move.kind === KeyAction.step && move.control === control && move.by > 0 === up)

type Row = { name: string; keys: readonly { code: string; mark?: string }[] }

function deckRows(deck: DeckId, legends: BoothLegends, labels: DjBoothConsoleLabels): Row[] {
  const letter = legends.decks[deck]
  const nudgeCode = (ahead: boolean) =>
    codeOf((move) => move.kind === KeyAction.nudge && move.deck === deck && move.ahead === ahead)
  return [
    {
      name: `${letter} ${labels.play}`,
      keys: [{ code: codeOf((move) => move.kind === KeyAction.play && move.deck === deck) }],
    },
    {
      name: `${letter} ${legends.cue}`,
      keys: [{ code: codeOf((move) => move.kind === KeyAction.cue && move.deck === deck) }],
    },
    {
      name: `${letter} ${labels.fader}`,
      keys: [
        { code: stepCode(`${deck}.fader`, false), mark: "−" },
        { code: stepCode(`${deck}.fader`, true), mark: "+" },
      ],
    },
    {
      name: `${letter} ${labels.pitch}`,
      keys: [
        { code: stepCode(`${deck}.pitch`, false), mark: "−" },
        { code: stepCode(`${deck}.pitch`, true), mark: "+" },
      ],
    },
    { name: `${letter} ${labels.holdBack}`, keys: [{ code: nudgeCode(false) }] },
    { name: `${letter} ${labels.pushAhead}`, keys: [{ code: nudgeCode(true) }] },
  ]
}

/**
 * An icon button that lists the booth's keyboard shortcuts, each named like its control and shown as this keyboard
 * prints it. With `controller`, a menu item elsewhere can open the list against another anchor; `trigger` false leaves
 * the button out.
 */
function DjBoothShortcuts({
  legends,
  labels,
  controller,
  trigger = true,
  triggerClassName,
}: {
  legends: BoothLegends
  labels: DjBoothConsoleLabels & DjBoothShortcutLabels
  controller?: PopoverController
  trigger?: boolean
  triggerClassName?: string
}): ReactNode {
  const letter = useKeyLetters()
  const crossfader: Row = {
    name: legends.crossfader,
    keys: [
      { code: stepCode(MasterControl.crossfader, false), mark: legends.decks.a },
      { code: stepCode(MasterControl.crossfader, true), mark: legends.decks.b },
    ],
  }
  const sections = [...deckIds.map((deck) => deckRows(deck, legends, labels)), [crossfader]]

  return (
    <Popover controller={controller}>
      {trigger ? (
        <PopoverTrigger size="icon" variant="ghost" aria-label={labels.shortcuts} className={triggerClassName}>
          <KeyboardIcon />
        </PopoverTrigger>
      ) : null}
      <PopoverContent className="dark w-auto">
        <PopoverTitle>{labels.shortcuts}</PopoverTitle>
        <PopoverDescription>{labels.shortcutsHint}</PopoverDescription>
        <div className="flex flex-wrap gap-section">
          {sections.map((rows) => (
            <dl key={rows[0]?.name} className="flex min-w-48 flex-col gap-items">
              {rows.map((row) => (
                <div key={row.name} className="flex items-center justify-between gap-group">
                  <dt className="text-body-sm text-muted-foreground">{row.name}</dt>
                  <dd className="flex items-center gap-items">
                    {row.keys.map((key) => (
                      <span key={key.code} className="inline-flex items-center gap-inline">
                        {key.mark ? <span className="text-caption text-muted-foreground">{key.mark}</span> : null}
                        <Kbd>{letter(key.code)}</Kbd>
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

export { DjBoothShortcuts, djBoothShortcutLabels }
export type { DjBoothShortcutLabels }
