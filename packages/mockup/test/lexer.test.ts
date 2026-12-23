import { describe, expect, test } from "vitest"

import { importRule, importsOf, partStyleProblems, sourceProblems, viewportProblems } from "../src/checks"
import { maskSource } from "../src/lexer"

const allowed = importRule(["@/components/"], new Set(["react"]))
const rules = (source: string, file = "screen.tsx") =>
  sourceProblems(file, source, allowed).map(({ line, column, rule }) => `${line}:${column} ${rule}`)

describe("maskSource", () => {
  test("keeps every offset and line break", () => {
    const source = 'const a = "x" // note\n/* two\nlines */ const b = `t ${a} u`\n'
    const masked = maskSource(source, { strings: true, jsx: true })
    expect(masked).toHaveLength(source.length)
    expect(masked).toBe('const a = " "        \n      \n         const b = `  ${a}  `\n')
    expect(maskSource(source, { strings: false, jsx: true })).toBe(
      'const a = "x"        \n      \n         const b = `t ${a} u`\n',
    )
  })

  test("reads an apostrophe and a URL in JSX text as text, and blanks it", () => {
    const source = '<p>Don\'t go to http://x.dev</p>\nconst a = "<button>" // <input>\n'
    const blanked = `<p>${" ".repeat(24)}</p>\nconst a = "${" ".repeat(8)}"${" ".repeat(11)}\n`
    expect(maskSource(source, { strings: true, jsx: true })).toBe(blanked)
    expect(maskSource(source, { strings: false, jsx: true })).toBe(blanked.replace(`"${" ".repeat(8)}"`, '"<button>"'))
  })

  test("keeps the expressions inside JSX text", () => {
    const source = "<p>\n  fetch() {fetch(url)} <b>{`x`}</b>\n</p>"
    expect(maskSource(source, { strings: true, jsx: true })).toBe(
      "<p>\n" + " ".repeat(10) + "{fetch(url)} <b>{` `}</b>\n</p>",
    )
  })

  test("reads a regular expression with quotes, after an arrow too", () => {
    const source = "const quoted = (s) => /[\"']/.test(s) // a 'note\nfetch(url)\n"
    const masked = maskSource(source, { strings: true, jsx: true })
    expect(masked.split("\n")[1]).toBe("fetch(url)")
    expect(masked).not.toContain("note")
  })

  test("leaves a TypeScript generic arrow and a tag's type arguments as code", () => {
    const source = [
      "type Render = <Row>(props: Row) => Node // a comment",
      "const pick = <T,>(value: T) => value // another",
      'const item = <Item<T> label="x" /> // a third',
    ].join("\n")
    expect(maskSource(source, { strings: false, jsx: true })).not.toMatch(/comment|another|third/)
  })

  test("blanks comments between a tag's attributes", () => {
    const source = '<Button\n  // a <button> in a note\n  className="h-8"\n/>\n'
    expect(maskSource(source, { strings: false, jsx: true })).not.toContain("<button>")
  })
})

describe("rules over code only", () => {
  test("a control, a network call or an import in a comment, a string or JSX text is not reported", () => {
    const source = [
      'import { Button } from "@/components/ui/button"',
      '// fetch(url), <button>, import x from "left-pad"',
      "/* <input /> and new WebSocket(url) */",
      "const help = \"use fetch(url) or <select>, then import x from 'left-pad'\"",
      "const sample = `<textarea /> ${1}`",
      "export default function Screen() {",
      '  return <Button aria-label="<button>">Don\'t fetch(this)</Button>',
      "}",
    ].join("\n")
    expect(rules(source)).toEqual([])
  })

  test("still reports the code itself, around strings and comments", () => {
    const source = [
      'import pad from "left-pad" // a note',
      "export default function Screen() {",
      "  const label = \"a 'quoted' word\"",
      "  void fetch(`/api/${label}`)",
      "  return <button>{label}</button>",
      "}",
    ].join("\n")
    expect(rules(source)).toEqual(["1:1 import-specifier", "4:8 no-network", "5:10 bare-control"])
  })

  test("importsOf leaves out an import written in a comment or a string", () => {
    const source = [
      '// import { A } from "@registry/a"',
      'const code = `import { B } from "@registry/b"`',
      'import { C } from "@registry/c"',
      'const D = await import("@registry/d")',
    ].join("\n")
    expect(importsOf(source, "screen.tsx")).toEqual([
      { specifier: "@registry/c", line: 3, column: 1 },
      { specifier: "@registry/d", line: 4, column: 17 },
    ])
  })

  test("the viewport and style rules skip comments and still read class strings", () => {
    const source = [
      "// h-screen and bg-white were here",
      '/* w-[13px] */ export const Part = () => <div className="h-screen bg-white w-[13px]" />',
    ].join("\n")
    expect(viewportProblems("parts/part.tsx", source).map(({ line, column }) => `${line}:${column}`)).toEqual(["2:58"])
    expect(
      partStyleProblems("parts/part.tsx", source).map(({ line, column, rule }) => `${line}:${column} ${rule}`),
    ).toEqual(["2:67 shadcn/no-raw-colors", "2:76 shadcn/no-arbitrary-values"])
  })
})
