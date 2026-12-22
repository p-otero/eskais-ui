import { defineLabels, type LabelsOf } from "./define-labels.ts"
import { appearanceScreenEn } from "./catalog-en-appearance.ts"
import { settingsScreenEn } from "./catalog-en-parts.ts"
import type { SettingsScreenLabels } from "../core/data-labels.ts"
import type { AppearanceScreenLabels } from "../core/appearance-labels.ts"
import type { MessageValues } from "./format.ts"

const choices = {
  colorScheme: ["system", "light", "dark"],
  theme: ["default", "compact", "glass", "liquid"],
  palette: ["default", "neutral", "blue", "violet", "green", "orange"],
  density: ["default", "compact"],
  radius: ["default", "none", "sm", "md", "lg", "full"],
} as const

/** `AppearanceScreenLabels` in a locale; `useLabels(appearanceScreenLabelsOf)` reads it in the layer's. */
export const appearanceScreenLabelsOf: LabelsOf<AppearanceScreenLabels> = /* @__PURE__ */ defineLabels(
  { appearanceScreen: appearanceScreenEn },
  ({ t }) => {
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
  },
)

/** `SettingsScreenLabels` in a locale; `useLabels(settingsScreenLabelsOf)` reads it in the layer's. */
export const settingsScreenLabelsOf: LabelsOf<SettingsScreenLabels> = /* @__PURE__ */ defineLabels(
  { settingsScreen: settingsScreenEn },
  ({ t }) => ({
    title: t("settingsScreen.title"),
    saved: t("settingsScreen.saved"),
    reset: t("settingsScreen.reset"),
    changed: t("settingsScreen.changed"),
  }),
)
