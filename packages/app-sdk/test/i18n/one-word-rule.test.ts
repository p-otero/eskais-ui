import { describe, expect, test } from "vitest"
import { z } from "zod"

import { settingsTitle } from "../../src/entry/blocks.ts"
import { defineSettings } from "../../src/entry/settings.ts"
import {
  choiceField,
  data,
  defineAction,
  defineLocale,
  defineResource,
  defineValues,
  memoryService,
  msg,
  textField,
  type Locale,
} from "../../src/index.ts"

const spanish = defineLocale("es", { messages: { own: { message: "Mensaje", function: "Función" } } })

const forms = {
  "a plain text": "Plain",
  "a message": msg("own.message"),
  "a function": (_: unknown, locale: Locale | undefined) => locale?.t("own.function") ?? "Function",
}
type Form = (typeof forms)[keyof typeof forms]

type Worded = { key: string; word: (locale: Locale) => string | undefined }

function tickets(one: Form, label: Form, open: Form) {
  return defineResource("tickets", {
    one,
    other: "Tickets",
    service: memoryService(z.object({ id: z.number(), subject: z.string(), state: z.string() }), { rows: [] }),
    title: (row) => row.subject,
    fields: { id: data(z.number()), subject: textField({ label }), state: choiceField(defineValues({ open })) },
  })
}

const definitions: Record<string, (form: Form) => Worded> = {
  "a resource": (form) => {
    const resource = tickets(form, "Subject", "Open")
    return { key: resource["~catalog"].key("one"), word: (locale) => resource.in(locale).label(1) }
  },
  "a field": (form) => {
    const resource = tickets("Ticket", form, "Open")
    return {
      key: resource["~catalog"].key("fields.subject"),
      word: (locale) => resource.in(locale).fieldLabel("subject"),
    }
  },
  "a choice in a resource": (form) => {
    const resource = tickets("Ticket", "Subject", form)
    return {
      key: resource["~catalog"].key("values.state.open"),
      word: (locale) =>
        resource
          .in(locale)
          .columns()
          .find((column) => column.key === "state")?.options?.[0]?.label,
    }
  },
  "an action": (form) => {
    const action = defineAction({ id: "close", label: form, run: () => Promise.resolve() })
    return { key: action["~catalog"].key("label"), word: (locale) => action.in(locale).label }
  },
  settings: (form) => {
    const settings = defineSettings({
      id: "store",
      label: form,
      fields: { name: textField({ required: true }) },
      defaults: { name: "" },
    })
    return { key: settings["~catalog"].key("title"), word: (locale) => settingsTitle(settings, locale) }
  },
  values: (form) => {
    const values = defineValues({ open: form })
    return { key: values["~catalog"].key("open"), word: (locale) => values.in(locale).label("open") }
  },
}

async function spanishTranslating(key: string): Promise<Locale> {
  const words = { any: () => Promise.resolve({ default: [{ language: "es", words: new Map([[key, "Traducción"]]) }] }) }
  const { scopes } = defineLocale("es", { base: spanish, words })
  await scopes?.load()
  return scopes?.latest() ?? spanish
}

const expected: Record<keyof typeof forms, { alone: string; withTranslation: string }> = {
  "a plain text": { alone: "Plain", withTranslation: "Traducción" },
  "a message": { alone: "Mensaje", withTranslation: "Mensaje" },
  "a function": { alone: "Función", withTranslation: "Función" },
}

describe("a translation goes before a plain text, and never before a message or a function", () => {
  describe.each(Object.entries(definitions))("%s", (_name, define) => {
    test.each(Object.entries(forms))("%s", async (name, form) => {
      const { key, word } = define(form)
      const { alone, withTranslation } = Object.entries(expected).find(([each]) => each === name)![1]
      expect(word(spanish)).toBe(alone)
      expect(word(await spanishTranslating(key))).toBe(withTranslation)
    })
  })
})
