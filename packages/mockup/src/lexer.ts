const Mode = { code: "code", template: "template", tag: "tag", children: "children" } as const
type Mode = (typeof Mode)[keyof typeof Mode]

// Spec: `braces` counts the open braces of a code frame, and the open angle brackets of a tag's type arguments.
type Frame = { mode: Mode; braces: number }

export type MaskOptions = {
  /** Blank string, template and regular expression literals too, not only comments. */
  strings: boolean
  /** Read JSX, so an apostrophe or `//` in its text doesn't open a string or a comment; its text is blanked too. */
  jsx: boolean
}

const VALUE_BEFORE_REGEX = new Set([
  "",
  "(",
  ",",
  "=",
  ":",
  "[",
  "!",
  "&",
  "|",
  "?",
  "{",
  ";",
  "+",
  "-",
  "*",
  "%",
  "~",
  "^",
])
const KEYWORDS = new Set([
  "return",
  "typeof",
  "instanceof",
  "in",
  "of",
  "new",
  "delete",
  "void",
  "throw",
  "case",
  "do",
  "else",
  "yield",
  "await",
  "default",
])
const KEYWORD = "keyword"
const VALUE = "value"
const ARROW = "=>"
const GENERIC = /^<[A-Za-z_$][\w$]*\s*(?:,|extends\b)/
const GENERIC_FUNCTION = /^<[A-Za-z_$][\w$]*>\s*\((?:[^()]|\([^()]*\))*\)\s*(?::[^=;{}]+)?=>/
const ELEMENT_START = /[A-Za-z_$>]/

export function isJsxFile(path: string): boolean {
  return /\.[jt]sx$/.test(path)
}

function regexAllowed(previous: string): boolean {
  return previous === KEYWORD || previous === ARROW || VALUE_BEFORE_REGEX.has(previous)
}

function quotedEnd(source: string, from: number, quote: string, multiline: boolean): number {
  let index = from + 1
  while (index < source.length) {
    const char = source[index]
    if (char === "\\" && !multiline) index += 2
    else if (char === quote) return index
    else if (char === "\n" && !multiline) return index
    else index += 1
  }
  return source.length
}

function regexEnd(source: string, from: number): number {
  let index = from + 1
  let inClass = false
  while (index < source.length && source[index] !== "\n") {
    const char = source[index]
    if (char === "\\") index += 1
    else if (char === "[") inClass = true
    else if (char === "]") inClass = false
    else if (char === "/" && !inClass) return index
    index += 1
  }
  return -1
}

/**
 * The source with its comments and JSX text (and with `strings`, its string, template and regular expression literals)
 * blanked out, keeping every offset and line break, so a rule written as a regular expression over the text matches
 * code only.
 * It is a lexer, not a parser: TypeScript's generic arrows in a .tsx file read as JSX, which leaves what follows as it is.
 */
export function maskSource(source: string, options: MaskOptions): string {
  const out = source.split("")
  const blank = (from: number, to: number) => {
    for (let index = from; index < to; index += 1) if (out[index] !== "\n" && out[index] !== "\r") out[index] = " "
  }
  const stack: Frame[] = [{ mode: Mode.code, braces: 0 }]
  let previous = ""
  let index = 0
  const closeElement = () => {
    stack.pop()
    previous = VALUE
  }
  while (index < source.length) {
    const frame = stack.at(-1) ?? { mode: Mode.code, braces: 0 }
    const char = source[index] ?? ""
    const next = source[index + 1] ?? ""
    if (frame.mode === Mode.template) {
      if (char === "\\") {
        if (options.strings) blank(index, index + 2)
        index += 2
      } else if (char === "`") {
        stack.pop()
        previous = VALUE
        index += 1
      } else if (char === "$" && next === "{") {
        stack.push({ mode: Mode.code, braces: 0 })
        previous = "{"
        index += 2
      } else {
        if (options.strings) blank(index, index + 1)
        index += 1
      }
      continue
    }
    if (frame.mode === Mode.children) {
      if (char === "{") {
        stack.push({ mode: Mode.code, braces: 0 })
        previous = "{"
        index += 1
      } else if (char === "<" && next === "/") {
        const end = source.indexOf(">", index)
        index = end === -1 ? source.length : end + 1
        closeElement()
      } else if (char === "<") {
        stack.push({ mode: Mode.tag, braces: 0 })
        index += 1
      } else {
        blank(index, index + 1)
        index += 1
      }
      continue
    }
    if (frame.mode === Mode.tag) {
      if (char === "{") {
        stack.push({ mode: Mode.code, braces: 0 })
        previous = "{"
        index += 1
      } else if (char === '"' || char === "'") {
        const end = quotedEnd(source, index, char, true)
        if (options.strings) blank(index + 1, end)
        index = end + 1
      } else if (char === "/" && (next === "*" || next === "/")) {
        const end = next === "*" ? source.indexOf("*/", index + 2) : source.indexOf("\n", index)
        const stop = end === -1 ? source.length : next === "*" ? end + 2 : end
        blank(index, stop)
        index = stop
      } else if (char === "<") {
        frame.braces += 1
        index += 1
      } else if (char === ">" && frame.braces > 0) {
        frame.braces -= 1
        index += 1
      } else if (char === "/" && next === ">") {
        index += 2
        closeElement()
      } else if (char === ">") {
        stack[stack.length - 1] = { mode: Mode.children, braces: 0 }
        index += 1
      } else index += 1
      continue
    }
    if (char === "/" && next === "/") {
      const end = source.indexOf("\n", index)
      const stop = end === -1 ? source.length : end
      blank(index, stop)
      index = stop
      continue
    }
    if (char === "/" && next === "*") {
      const end = source.indexOf("*/", index + 2)
      const stop = end === -1 ? source.length : end + 2
      blank(index, stop)
      index = stop
      continue
    }
    if (char === '"' || char === "'") {
      const end = quotedEnd(source, index, char, false)
      if (options.strings) blank(index + 1, end)
      index = end + 1
      previous = VALUE
      continue
    }
    if (char === "`") {
      stack.push({ mode: Mode.template, braces: 0 })
      index += 1
      continue
    }
    if (char === "/" && regexAllowed(previous)) {
      const end = regexEnd(source, index)
      if (end !== -1) {
        if (options.strings) blank(index + 1, end)
        index = end + 1
        previous = VALUE
        continue
      }
    }
    if (
      char === "<" &&
      options.jsx &&
      regexAllowed(previous) &&
      ELEMENT_START.test(next) &&
      !GENERIC.test(source.slice(index, index + 80)) &&
      !GENERIC_FUNCTION.test(source.slice(index, index + 400))
    ) {
      stack.push({ mode: Mode.tag, braces: 0 })
      index += 1
      continue
    }
    if (char === "{") frame.braces += 1
    else if (char === "}") {
      if (frame.braces > 0) frame.braces -= 1
      else if (stack.length > 1) {
        stack.pop()
        index += 1
        previous = VALUE
        continue
      }
    }
    const word = /^[\w$]+/.exec(source.slice(index, index + 64))?.[0]
    if (word !== undefined) {
      previous = KEYWORDS.has(word) ? KEYWORD : VALUE
      index += word.length
      continue
    }
    if (!/\s/.test(char)) previous = char === ">" && source[index - 1] === "=" ? ARROW : char
    index += 1
  }
  return out.join("")
}
