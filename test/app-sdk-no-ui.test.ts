import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"

import { expect, test } from "vitest"

const root = join(import.meta.dirname, "..")
const source = join(root, "packages", "app-sdk", "src")

const files = readdirSync(source, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.tsx?$/u.test(file))
  .map((file) => ({
    path: relative(root, join(source, file)).replaceAll("\\", "/"),
    code: readFileSync(join(source, file), "utf8"),
  }))

/** What draws: UI SDK, icons, styling helpers, the DOM renderer and the registry's own files. */
const uiImport = /^(?:@ui-sdk\/|lucide-react$|react-dom(?:\/|$)|class-variance-authority$|tailwind-merge$|clsx$|@\/)/u

const specifiers = (code: string) =>
  [...code.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)"([^"]+)"/gu)].map((match) => match[1]!)

/** Comments and strings, which may hold a tag as text (`"I accept the <link>terms</link>"`). */
const prose = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/gu

/**
 * The elements a file writes in JSX, like `<div>`: a lower-case tag where an expression starts, so a generic
 * (`Promise<void>`) or a comparison isn't one; components (`<Suspense>`, the app's own) start with a capital.
 */
const domElements = (code: string) =>
  [...code.replace(prose, '""').matchAll(/(?:^|[\s(?:{},=&|]|return)<([a-z][a-z0-9]*)(?=[\s/>])/gmu)].map(
    (match) => match[1]!,
  )

/** The elements a file may render, with why: none of them draws. */
const allowedElements: Record<string, { elements: readonly string[]; why: string }> = {
  "packages/app-sdk/src/react/appearance-script.tsx": {
    elements: ["script"],
    why: "the look's inline script for <head>, which runs before the first paint",
  },
}

test("App SDK imports nothing that draws: no UI SDK, icons, styling helpers, react-dom or registry file", () => {
  const found = files.flatMap(({ path, code }) =>
    specifiers(code)
      .filter((specifier) => uiImport.test(specifier))
      .map((specifier) => `${path} → ${specifier}`),
  )
  expect(found).toEqual([])
})

test("App SDK renders no element of its own, except the ones listed with why", () => {
  const found = files
    .filter(({ path }) => path.endsWith(".tsx"))
    .flatMap(({ path, code }) =>
      domElements(code)
        .filter((element) => !(allowedElements[path]?.elements.includes(element) ?? false))
        .map((element) => `${path} → <${element}>`),
    )
  expect(found).toEqual([])
})

test("every allowed element is still there, so the list shrinks with the code", () => {
  for (const [path, { elements }] of Object.entries(allowedElements)) {
    const code = files.find((file) => file.path === path)?.code ?? ""
    expect(
      elements.filter((element) => !domElements(code).includes(element)),
      path,
    ).toEqual([])
  }
})
