import { describe, expect, test } from "vitest"

import de from "../../locales/de.json"
import en from "../../locales/en.json"
import es from "../../locales/es.json"
import fr from "../../locales/fr.json"
import pt from "../../locales/pt.json"
import { checkMessage } from "../../src/i18n/format.ts"
import { dataLabelsOf } from "../../src/index.ts"
import { defineLocale, type Messages } from "../../src/index.ts"
import { flattenCatalog } from "../../src/i18n/define-locale.ts"
import { Gender } from "../../src/i18n/messages.ts"

const translations: Record<string, Messages> = { es, fr, de, pt }

type Shape = { args: Set<string>; plurals: Map<string, Set<string>>; selects: Map<string, Set<string>> }

const BranchingKind = { plural: "plural", selectordinal: "selectordinal", select: "select" } as const

const branchingKinds = new Set<string>(Object.values(BranchingKind))

function shapeOf(message: string): Shape {
  const shape: Shape = { args: new Set(), plurals: new Map(), selects: new Map() }
  let at = 0
  const word = () => {
    const match = /^\s*([^\s,{}]+)\s*/.exec(message.slice(at))
    if (!match) throw new SyntaxError(`Expected a word at ${String(at)} in ${message}`)
    at += match[0].length
    return match[1]!
  }
  const text = (inBranch: boolean): void => {
    while (at < message.length) {
      const char = message[at]
      if (char === "'" && message[at + 1] === "'") at += 2
      else if (char === "'" && "{}#".includes(message[at + 1] ?? "")) at = message.indexOf("'", at + 1) + 1
      else if (char === "{") {
        at += 1
        argument()
      } else if (char === "}") {
        if (inBranch) return
        throw new SyntaxError(`Unbalanced } in ${message}`)
      } else at += 1
    }
  }
  const argument = () => {
    const name = word().replace(/^./, (first) => first.toLowerCase())
    shape.args.add(name)
    if (message[at] === "}") {
      at += 1
      return
    }
    at += 1
    const kind = word()
    if (!branchingKinds.has(kind)) {
      at = message.indexOf("}", at) + 1
      return
    }
    at += 1
    const branches = new Set<string>()
    ;(kind === BranchingKind.select ? shape.selects : shape.plurals).set(name, branches)
    while (message[at] !== "}") {
      const key = word()
      if (key.startsWith("offset:")) continue
      branches.add(key)
      at += 1
      text(true)
      at += 1
      while (/\s/.test(message[at] ?? "")) at += 1
    }
    at += 1
  }
  text(false)
  shape.args.delete("gender")
  shape.selects.delete("gender")
  return shape
}

const english = flattenCatalog(en)

describe.each(Object.entries(translations))("the %s catalog", (code, catalog) => {
  const own = flattenCatalog(catalog)

  test("has exactly en's keys", () => {
    expect(Object.keys(own).toSorted()).toEqual(Object.keys(english).toSorted())
  })

  test("is valid ICU MessageFormat", () => {
    for (const [key, message] of Object.entries(own)) expect(() => checkMessage(message), key).not.toThrow()
  })

  test("uses en's arguments and select branches, and every plural has its language's forms", () => {
    const categories = new Intl.PluralRules(code).resolvedOptions().pluralCategories.filter((form) => form !== "many")
    for (const [key, message] of Object.entries(english)) {
      const theirs = shapeOf(message)
      const mine = shapeOf(own[key] ?? "")
      expect([...mine.args].toSorted(), key).toEqual([...theirs.args].toSorted())
      expect(new Map([...mine.selects].map(([name, keys]) => [name, [...keys].toSorted()])), key).toEqual(
        new Map([...theirs.selects].map(([name, keys]) => [name, [...keys].toSorted()])),
      )
      for (const [name, forms] of mine.plurals)
        for (const form of categories) expect(forms, `${key}: ${name} lacks ${form}`).toContain(form)
    }
  })

  test("renders every generic text", () => {
    const labels = dataLabelsOf(defineLocale(code, { messages: catalog }))
    expect(labels.create("Item")).not.toMatch(/[{}]/)
    expect(labels.range({ from: 1, to: 20, total: 312, estimate: true })).toMatch(/312/)
    expect(labels.removed(2, "Items")).toMatch(/2/)
  })
})

test.each([
  { code: "en", messages: en, words: ["Create product", "Save changes"] },
  { code: "es", messages: es, words: ["Crear product", "Guardar cambios"] },
  { code: "fr", messages: fr, words: ["Créer product", "Enregistrer les modifications"] },
  { code: "de", messages: de, words: ["Product anlegen", "Änderungen speichern"] },
  { code: "pt", messages: pt, words: ["Criar product", "Guardar alterações"] },
])("a form's submit button in $code", ({ code, messages, words }) => {
  const labels = dataLabelsOf(defineLocale(code, { messages }))
  expect([labels.createRecord("Product"), labels.saveChanges]).toEqual(words)
})

describe("gender", () => {
  test("French, German and Portuguese agree with a feminine resource", () => {
    const french = dataLabelsOf(defineLocale("fr", { messages: fr }), Gender.feminine)
    expect(french.create("Facture")).toBe("Nouvelle facture")
    expect(french.notFound("Facture")).toBe("Cette facture n'existe pas.")
    expect(french.selected(3)).toBe("3 sélectionnées")
    const german = dataLabelsOf(defineLocale("de", { messages: de }), Gender.feminine)
    expect(german.create("Rechnung")).toBe("Neue Rechnung")
    const portuguese = dataLabelsOf(defineLocale("pt", { messages: pt }), Gender.feminine)
    expect(portuguese.create("Fatura")).toBe("Nova fatura")
    expect(portuguese.created("F-7")).toBe("F-7 criada")
  })

  test("German keeps the noun's capital and has a neuter", () => {
    const locale = defineLocale("de", { messages: de })
    expect(dataLabelsOf(locale, Gender.neuter).create("Projekt")).toBe("Neues Projekt")
    expect(dataLabelsOf(locale, Gender.masculine).notFound("Auftrag")).toBe("Dieser Auftrag existiert nicht.")
    expect(dataLabelsOf(locale).empty("Aufträge")).toBe("Keine Aufträge")
  })
})
