import { describe, expect, test } from "vitest"

import { settingsFields } from "../../src/entry/blocks.ts"
import { defineSettings, memoryPreferences } from "../../src/entry/settings.ts"
import { latestOf } from "../../src/i18n/locale-scopes.ts"
import {
  choiceField,
  DecisionKind,
  defineLocale,
  defineValues,
  numberField,
  textField,
  translate,
} from "../../src/index.ts"

const density = defineValues({ comfortable: "Comfortable", compact: "Compact" })

const settingsOf = (stored: unknown) =>
  defineSettings({
    id: "store",
    label: "Store",
    fields: {
      density: choiceField(density, { label: "Density", required: true }),
      rows: numberField({ label: "Rows", required: true, min: 10, max: 100 }),
      low: numberField({ label: "Warn under", min: 0 }),
      note: textField({ label: "Note", description: "For whoever closes." }),
    },
    defaults: { density: "comfortable", rows: 25, low: 5, note: "" },
    check: ({ low, rows }) => ((low ?? 0) > rows ? { low: "Under the rows shown." } : undefined),
    storage: memoryPreferences({ "settings.store": stored }),
  })

describe("settings from their fields", () => {
  test("a stored value outside its field's limits takes its default", async () => {
    const settings = settingsOf({ density: "compact", rows: 5000 })
    expect(await settings.load()).toMatchObject({ density: "compact", rows: 25, low: 5 })
  })

  test("a write is refused at the field that fails, by its own limit or by the check", async () => {
    const settings = settingsOf({})
    await settings.load()
    const refused = await settings.set({ rows: 1 })
    expect(refused.kind).toBe(DecisionKind.denied)
    expect(refused).toHaveProperty("reason", expect.stringMatching(/^rows: .*10/u))
    expect(await settings.set({ low: 90 })).toMatchObject({
      kind: DecisionKind.denied,
      reason: "low: Under the rows shown.",
    })
    await settings.set({ rows: 50 })
    expect(settings.getSnapshot().values.rows).toBe(50)
  })

  test("the screen's fields come in their order, worded in the reader's language", async () => {
    const settings = settingsOf({})
    const es = defineLocale("es", {
      words: {
        "settings.store": () =>
          Promise.resolve({
            default: [
              translate(settings, "es", {
                title: "Tienda",
                fields: {
                  density: "Densidad",
                  rows: "Filas",
                  low: "Avisar por debajo de",
                  note: { label: "Nota", description: "Para quien cierra." },
                },
              }),
            ],
          }),
      },
    })
    expect(settingsFields(settings, undefined).map((field) => field.label)).toEqual([
      "Density",
      "Rows",
      "Warn under",
      "Note",
    ])
    await es.scopes!.load(["settings.store"])
    expect(settingsFields(settings, latestOf(es)).at(-1)?.description).toBe("Para quien cierra.")
    expect(settingsFields(settings, es.scopes!.latest()).map((field) => field.label)).toEqual([
      "Densidad",
      "Filas",
      "Avisar por debajo de",
      "Nota",
    ])
  })
})
