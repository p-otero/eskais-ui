/** Markdown pieces for the `.md` pages, `llms.txt` and the "Copy for agent" brief. */

function fence(code: string, language = "") {
  const longest = Math.max(2, ...[...code.matchAll(/`+/g)].map((match) => match[0].length))
  const ticks = "`".repeat(longest + 1)
  return `${ticks}${language}\n${code.replace(/\n+$/, "")}\n${ticks}`
}

const inlineCode = (text: string) => {
  const ticks = text.includes("`") ? "``" : "`"
  const pad = ticks.length > 1 ? " " : ""
  return `${ticks}${pad}${text}${pad}${ticks}`
}

/** Plain text written for HTML, safe as Markdown: a tag it names (`<kbd>`) becomes code instead of markup. */
const plain = (text: string) => text.replace(/<\/?[A-Za-z][\w.-]*(?:\s[^<>]*)?>/g, (tag) => inlineCode(tag))

const cell = (text: string) => text.replace(/\s*\n\s*/g, " ").replaceAll("|", "\\|")

const tableRow = (cells: readonly string[]) => `| ${cells.map(cell).join(" | ")} |`

function table(head: readonly string[], rows: readonly (readonly string[])[]) {
  return [tableRow(head), tableRow(head.map(() => "---")), ...rows.map(tableRow)].join("\n")
}

const bullets = (items: readonly string[]) => items.map((item) => `- ${item.replace(/\n/g, "\n  ")}`).join("\n")

/** Joins blocks with one blank line, dropping empty ones, and ends with a newline. */
const blocks = (...parts: (string | false | undefined)[]) =>
  `${parts
    .filter((part): part is string => typeof part === "string" && part.trim() !== "")
    .map((part) => part.trim())
    .join("\n\n")}\n`

export { blocks, bullets, cell, fence, inlineCode, plain, table }
