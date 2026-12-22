/** A modifier: `mod` is ⌘ on Apple's platforms and Ctrl elsewhere. */
export const ShortcutModifier = { mod: "mod", ctrl: "ctrl", meta: "meta", alt: "alt", shift: "shift" } as const
export type ShortcutModifier = (typeof ShortcutModifier)[keyof typeof ShortcutModifier]

const letters = "abcdefghijklmnopqrstuvwxyz"
const digits = "0123456789"
const symbols = "/?,.;:'\"[]{}-_=`~\\|<>!@#$%^&*()"
const named = [
  "enter",
  "return",
  "escape",
  "esc",
  "tab",
  "space",
  "backspace",
  "delete",
  "del",
  "insert",
  "home",
  "end",
  "pageup",
  "pagedown",
  "arrowup",
  "arrowdown",
  "arrowleft",
  "arrowright",
  "up",
  "down",
  "left",
  "right",
] as const
const functionKeys = ["f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12"] as const

type Chars<S extends string> = S extends `${infer First}${infer Rest}` ? First | Chars<Rest> : never

/** A key a shortcut ends with, lower case: a letter, a digit, a symbol, `enter`, `escape`, an arrow, `f1`… */
export type ShortcutKey =
  | Chars<typeof letters>
  | Chars<typeof digits>
  | Chars<typeof symbols>
  | (typeof named)[number]
  | (typeof functionKeys)[number]

type Modifiers<Left extends ShortcutModifier, Depth extends unknown[]> = Depth["length"] extends 3
  ? never
  : { [M in Left]: `${M}+` | `${M}+${Modifiers<Exclude<Left, M>, [...Depth, unknown]>}` }[Left]

/**
 * Keys a person presses: up to three modifiers and a key, `"mod+k"`, `"mod+shift+r"`, `"?"`, or two plain keys in a
 * row, `"g o"`. A misspelt one fails to compile: `"mod+shfit+r"`.
 */
export type Shortcut =
  | ShortcutKey
  | `${Modifiers<ShortcutModifier, []>}${ShortcutKey}`
  | `${ShortcutKey} ${ShortcutKey}`

const keys: ReadonlySet<string> = new Set([
  ...letters.split(""),
  ...digits.split(""),
  ...symbols.split(""),
  ...named,
  ...functionKeys,
])
const modifiers: ReadonlySet<string> = new Set(Object.values(ShortcutModifier))

function isChord(step: string) {
  const parts = step.split("+")
  const key = parts.pop()
  return (
    key !== undefined &&
    keys.has(key) &&
    parts.length <= 3 &&
    new Set(parts).size === parts.length &&
    parts.every((part) => modifiers.has(part))
  )
}

/** Whether `text` is a `Shortcut`, for a value the compiler didn't see: one read from JSON, or a check's. */
export function isShortcut(text: string): text is Shortcut {
  const steps = text.split(" ")
  if (steps.length === 1) return isChord(text)
  return steps.length === 2 && steps.every((step) => keys.has(step))
}
