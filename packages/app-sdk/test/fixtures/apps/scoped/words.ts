import { defineSettings } from "../../../../src/entry/settings.ts"
import { defineValues, defineWords, numberField } from "../../../../src/index.ts"

export const density = defineValues({ cosy: "Cosy", tight: "Tight" })
export const colour = defineValues({ red: "Red" })
export const screen = defineWords("notes-screen", { title: "My notes" })
export const preferences = defineSettings({
  id: "notes",
  label: "Preferences",
  fields: { rows: numberField({ label: "Rows", description: "Per page." }) },
  defaults: { rows: 10 },
})
