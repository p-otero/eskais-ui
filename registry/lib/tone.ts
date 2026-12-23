/**
 * The one vocabulary for what a status means, shared by Badge, Alert, StatusPill, Progress, Meter and Toast.
 * `violet` is a decorative category tone (a label, a kind of item), not a status.
 */
const tones = ["neutral", "info", "success", "warning", "destructive", "violet"] as const

type Tone = (typeof tones)[number]

/** The same tones by name, for code that avoids loose string literals: `tone={Tone.success}`. */
const Tone = {
  neutral: "neutral",
  info: "info",
  success: "success",
  warning: "warning",
  destructive: "destructive",
  violet: "violet",
} as const satisfies { [name in Tone]: name }

/** An action's tone: the default look, or destructive for one that can't be undone. */
const ActionTone = { default: "default", destructive: Tone.destructive } as const
type ActionTone = (typeof ActionTone)[keyof typeof ActionTone]

export { ActionTone, Tone, tones }
