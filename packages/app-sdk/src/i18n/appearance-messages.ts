import type { DataLabels } from "../core/data-labels.ts"
import type { AppearanceScreenLabels } from "../core/appearance-labels.ts"
import type { MessageValues } from "./format.ts"

type Translate = (key: string, values?: MessageValues) => string

const choices = {
  colorScheme: ["system", "light", "dark"],
  theme: ["default", "compact", "glass", "liquid"],
  palette: ["default", "neutral", "blue", "violet", "green", "orange"],
  density: ["default", "compact"],
  radius: ["default", "none", "sm", "md", "lg", "full"],
} as const

export function appearanceLabelsOf(t: Translate): AppearanceScreenLabels {
  const a = (key: string, values?: MessageValues) => t(`appearanceScreen.${key}`, values)
  const named = (field: keyof typeof choices) =>
    Object.fromEntries(choices[field].map((value) => [value, a(`values.${field}.${value}`)]))
  return {
    title: a("title"),
    personal: a("personal"),
    organization: a("organization"),
    organizationDescription: a("organizationDescription"),
    fields: {
      colorScheme: a("fields.colorScheme"),
      theme: a("fields.theme"),
      palette: a("fields.palette"),
      density: a("fields.density"),
      radius: a("fields.radius"),
    },
    inherit: (value) => a("inherit", { value }),
    discard: a("discard"),
    notOneOf: (value, list) => a("notOneOf", { value, choices: list }),
    values: {
      colorScheme: named("colorScheme"),
      theme: named("theme"),
      palette: named("palette"),
      density: named("density"),
      radius: named("radius"),
    },
  }
}

export function settingsScreenLabelsOf(t: Translate): DataLabels["settingsScreen"] {
  return {
    title: t("settingsScreen.title"),
    saved: t("settingsScreen.saved"),
    reset: t("settingsScreen.reset"),
    changed: t("settingsScreen.changed"),
  }
}
