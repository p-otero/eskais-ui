import { globSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { expect, test } from "vitest"

const root = join(import.meta.dirname, "..")
const outlineWidth = /^((?:.+:)?)outline-(?:\d+|\[\d[^\]]*\])$/
const outlineStyles = ["solid", "dashed", "dotted", "double"]
const onPseudoElement = /(?:^|:)(?:before|after):/

/**
 * Tailwind's `outline-none` and `outline-hidden` leave `--tw-outline-style: none` on the element, and `outline-2` draws
 * with that variable, so a width under a variant draws nothing unless the same string sets the style under it too. The
 * variable isn't inherited, so a pseudo-element keeps the default.
 */
function undrawnOutlines(source: string) {
  return [...source.matchAll(/"[^"\n]*"|'[^'\n]*'|`[^`]*`/g)].flatMap(([literal]) => {
    const classes = literal.slice(1, -1).split(/\s+/)
    return classes.filter((name) => {
      const variants = outlineWidth.exec(name)?.[1]
      if (!variants || onPseudoElement.test(variants)) return false
      return !outlineStyles.some((style) => classes.includes(`${variants}outline-${style}`))
    })
  })
}

test("finds an outline that `outline-none` leaves undrawn, wherever the two classes are", () => {
  expect(undrawnOutlines('"outline-none focus-visible:outline-2"')).toEqual(["focus-visible:outline-2"])
  expect(undrawnOutlines('cn("outline-none", "focus-visible:outline-2")')).toEqual(["focus-visible:outline-2"])
  expect(undrawnOutlines('"[&_svg:focus-visible]:outline-[3px]"')).toEqual(["[&_svg:focus-visible]:outline-[3px]"])
  expect(undrawnOutlines('"focus-visible:outline-2 focus-visible:outline-solid"')).toEqual([])
  expect(undrawnOutlines('"focus-visible:before:outline-2"')).toEqual([])
  expect(undrawnOutlines('"outline-2 outline-card"')).toEqual([])
})

test("every focus outline in the registry and the apps is drawn", () => {
  const files = globSync(["registry/**/*.{ts,tsx,css}", "apps/*/src/**/*.{ts,tsx,css}"], { cwd: root })
  expect(files.length).toBeGreaterThan(100)
  const undrawn = files.flatMap((file) =>
    undrawnOutlines(readFileSync(join(root, file), "utf8")).map((name) => `${file}: ${name}`),
  )
  expect(undrawn).toEqual([])
})
