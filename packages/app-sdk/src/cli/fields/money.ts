import { MoneyUnits } from "../../field/field-constants.ts"
import { dirname } from "node:path"

import type { Edit } from "../migrate-source.ts"
import { removed } from "./action.ts"
import { wholeAmounts } from "./currency-calls.ts"
import { commented } from "./draft.ts"
import { type Expression, type Module, type Project } from "./project.ts"
import { localNames } from "./old-resource.ts"
import { callsFrom, isNamed, membersOf, quoted, textOf } from "./syntax.ts"
import type { AppMoney, FileWriter } from "./writer.ts"

const moneyMark = "say the money's currency and units once"
const testFile = /\.(?:test|spec)\.[cm]?[jt]sx?$/u
const minor = /\bminorUnits:\s*true\b/u
const amounts = /\bminorUnits:\s*true\b|\b(?:Column|Field)Kind\.currency\b/u
const money = new RegExp(`${amounts.source}|\\bcurrency:`, "u")

type Definition = { readonly module: Module; readonly start: number; readonly argument: Expression | undefined }

function calls(module: Module, exported: string): Definition[] {
  return localNames(module, exported).flatMap((name) =>
    [...module.code.matchAll(new RegExp(`(?<![\\w$.])${name}(?=\\s*(?:\\(|<|\\.strict\\())`, "gu"))].map((match) => {
      const strict = module.code.startsWith(".strict", match.index + name.length) ? ".strict".length : 0
      const from = callsFrom(module, strict === 0 ? match.index : match.index + name.length + 1)
      const span = from.calls.at(-1)?.args.at(-1)
      return { module, start: match.index, argument: span === undefined ? undefined : { module, span } }
    }),
  )
}

/** Each app of the project, and the money its definitions keep. */
export class AppsMoney {
  readonly #folders = new Map<string, Module[]>()

  readonly project: Project

  constructor(project: Project, files: readonly string[]) {
    this.project = project
    for (const file of files) {
      const module = project.module(file)
      const folder = project.packageFolder(file)
      this.#folders.set(folder, [...(this.#folders.get(folder) ?? []), module])
    }
  }

  /** The modules that share an app with `module`: itself when it makes one, else its package's when there's one. */
  #around(module: Module): Module[] | undefined {
    if (calls(module, "defineApp").length > 0 && testFile.test(module.file)) return [module]
    if (testFile.test(module.file)) return undefined
    const near = (this.#folders.get(this.project.packageFolder(module.file)) ?? []).filter(
      ({ file }) => !testFile.test(file),
    )
    const every = near.filter((each) => calls(each, "defineApp").length > 0)
    if (every.length <= 1) return every.length === 1 ? near : undefined
    // Spec: a `defineApp` may only name the languages; the app of a definition is the one with resources, the nearest.
    const apps = every.filter((each) =>
      calls(each, "defineApp").some(
        ({ argument }) => argument !== undefined && this.project.entries(argument)?.has("resources") === true,
      ),
    )
    const shared = (each: Module) => dirname(each.file) === dirname(module.file)
    if (every.some(({ file }) => file === module.file))
      return every.filter(shared).length === 1 ? near.filter(shared) : [module]
    const nearest = apps.length === 1 ? apps : apps.filter(shared)
    return nearest.length === 1 ? [...near.filter(shared), ...nearest] : undefined
  }

  currencyIn(modules: readonly Module[]): string | undefined {
    for (const module of modules)
      for (const { argument } of calls(module, "defineLocale")) {
        const found = argument === undefined ? undefined : this.project.entries(argument)?.get("currency")
        const text = found === undefined ? undefined : this.project.string(found)
        if (text !== undefined) return text
      }
    return undefined
  }

  /** The one currency its languages and apps say, or none when they say several. */
  only(): string | undefined {
    const every = new Set(
      [...this.#folders.values()]
        .flat()
        .flatMap((module) =>
          testFile.test(module.file)
            ? []
            : (this.currencyIn([module]) ??
              (calls(module, "defineApp").length > 0 ? this.of(module)?.currency : undefined) ??
              []),
        ),
    )
    return every.size === 1 ? [...every][0] : undefined
  }

  of(module: Module): AppMoney | undefined {
    const near = this.#around(module)
    if (near === undefined) return undefined
    for (const each of near)
      for (const { argument } of calls(each, "defineApp")) {
        const said = argument === undefined ? undefined : this.project.entries(argument)?.get("money")
        const parts = said === undefined ? undefined : this.project.entries(said)
        const currency = parts?.get("currency")
        const units = parts?.get("units")
        if (units !== undefined)
          return {
            currency: currency === undefined ? undefined : this.project.string(currency),
            units: this.project.string(units) === MoneyUnits.major ? MoneyUnits.major : MoneyUnits.minor,
          }
      }
    const currency = this.currencyIn(near)
    // Spec: a test's app has nobody to say its currency later, so each of its fields says what it was given.
    if (currency === undefined && testFile.test(module.file)) return undefined
    return {
      currency,
      units: near.some(({ code }) => minor.test(code)) ? MoneyUnits.minor : MoneyUnits.major,
    }
  }

  // Spec: with `money` in its `defineApp` the app is 0.13's already, and its amounts are given as it keeps them.
  #kept(module: Module): { inCents: boolean; givesCents: boolean } | undefined {
    const near = this.#around(module)
    const every = near ?? this.#folders.get(this.project.packageFolder(module.file)) ?? []
    const isSaid = every.some((each) =>
      calls(each, "defineApp").some(
        ({ argument }) => argument !== undefined && this.project.entries(argument)?.has("money") === true,
      ),
    )
    if (isSaid) return undefined
    const inCents = every.some(({ code }) => minor.test(code))
    return { inCents, givesCents: inCents && near !== undefined && this.currencyIn(near) !== undefined }
  }

  /** The amounts the file formats, in the units 0.12 read them in. */
  amounts(module: Module): Edit[] {
    const kept = this.#kept(module)
    return kept === undefined ? [] : wholeAmounts(module, kept)
  }

  // Spec: a language says no currency now, and what formatted an amount without one took it from there.
  #homeless(module: Module): Edit[] {
    return calls(module, "defineLocale").flatMap(({ argument }) => {
      const member = argument === undefined ? undefined : membersOf(module, argument.span)?.find(isNamed("currency"))
      if (member === undefined) return []
      const currency = textOf(module, member.value)
      const text = commented([
        `a language has no currency now, and this app has no \`defineApp\`: say \`${currency}\` in \`defineApp({ money: { currency: ${currency}, units } })\`, or in each amount: \`format(locale).currency(value, ${currency})\`.`,
      ])
      return [{ ...removed(module.code, member, module.text), text: `\n${text}` }]
    })
  }

  /** `money` in the file's `defineApp`, and its locales without the currency it takes over. */
  edits(writer: FileWriter): Edit[] {
    const { module } = writer
    const near = this.#around(module)
    const said = this.of(module)
    if (near === undefined || said === undefined) return this.#homeless(module)
    if (!near.some(({ code }) => money.test(code))) return []
    const isGuess = said.currency === undefined
    const edits: Edit[] = []
    for (const { argument } of isGuess && !near.some(({ code }) => amounts.test(code))
      ? []
      : calls(module, "defineApp")) {
      const members = argument === undefined ? undefined : membersOf(module, argument.span)
      if (argument === undefined || members === undefined || members.some(isNamed("money"))) continue
      if (isGuess && textOf(module, argument.span).includes(moneyMark)) continue
      const text =
        said.currency === undefined
          ? commented([`${moneyMark}: \`money: { currency: "EUR", units: MoneyUnits.${said.units} }\`.`])
          : `money: { currency: ${quoted(said.currency)}, units: ${writer.fromSdk("MoneyUnits")}.${said.units} },\n`
      const at = members[0]?.start ?? argument.span.start + 1
      edits.push({ start: at, end: at, text })
    }
    if (said.currency !== undefined)
      for (const { argument } of calls(module, "defineLocale")) {
        const member = argument === undefined ? undefined : membersOf(module, argument.span)?.find(isNamed("currency"))
        if (member !== undefined && textOf(module, member.value) !== "")
          edits.push(removed(module.code, member, module.text))
      }
    return edits
  }
}
