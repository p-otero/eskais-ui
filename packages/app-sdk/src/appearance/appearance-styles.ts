import { ValueType } from "../core/constants.ts"
import { isNumber, isRecord, isString } from "../core/guards.ts"
import { inProduction, warnInDevelopment } from "../core/development.ts"

function selectorsOf(rules: unknown, into: string[]) {
  if (!isRecord(rules) || !isNumber(rules.length)) return into
  for (let index = 0; index < rules.length; index += 1) {
    const rule: unknown = rules[index]
    if (!isRecord(rule)) continue
    if (isString(rule.selectorText)) into.push(rule.selectorText)
    selectorsOf(rule.cssRules, into)
  }
  return into
}

function pageSelectorsUnlessCrossOrigin(): string[] | undefined {
  const selectors: string[] = []
  for (const sheet of document.styleSheets) {
    try {
      selectorsOf(sheet.cssRules, selectors)
    } catch {
      return undefined
    }
  }
  return selectors
}

const escaped = (value: string) => value.replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&")

/** The values of `attribute` no selector names. */
export function unstyled(selectors: readonly string[], attribute: string, values: readonly string[]): string[] {
  return values.filter((value) => {
    const named = new RegExp(`\\[${attribute}\\s*=\\s*["']?${escaped(value)}["']?\\s*\\]`, "u")
    return !selectors.some((selector) => named.test(selector))
  })
}

const checked = new WeakSet<object>()
const ReadyState = { complete: "complete" } as const satisfies Record<string, DocumentReadyState>

/**
 * In development, once the page has loaded, warns about each offered theme and palette no stylesheet styles: a choice
 * that would change nothing. A page with a stylesheet it can't read (another origin's) isn't checked.
 */
export function warnMissingStyles(offered: { themes: readonly string[]; palettes: readonly string[] }) {
  if (inProduction() || typeof document === ValueType.undefined || checked.has(offered)) return
  checked.add(offered)
  const { themes, palettes } = offered
  const check = () => {
    const selectors = pageSelectorsUnlessCrossOrigin()
    if (selectors === undefined) return
    const missing = [
      ...unstyled(selectors, "data-theme", themes).map((theme) => `theme "${theme}"`),
      ...unstyled(selectors, "data-palette", palettes).map((palette) => `palette "${palette}"`),
    ]
    if (missing.length === 0) return
    warnInDevelopment(
      `defineAppearance offers ${missing.join(", ")}, which no stylesheet on this page styles. Pass \`themes\` and \`palettes\` with the ones the app installs.`,
    )
  }
  if (document.readyState === ReadyState.complete) queueMicrotask(check)
  else globalThis.addEventListener("load", check, { once: true })
}
