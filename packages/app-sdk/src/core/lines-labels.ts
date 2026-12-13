export type LinesLabels = {
  /** "Line 2". */
  line: (line: number) => string
  /** The button under the lines. */
  add: string
  remove: (line: number) => string
  moveUp: (line: number) => string
  moveDown: (line: number) => string
  total: string
  empty: string
  /** Announced after a move. */
  moved: (line: number, to: number) => string
  readOnly: string
  noLine: (line: string) => string
  first: (line: number) => string
  last: (line: number) => string
}

export const linesLabelsEn: LinesLabels = {
  line: (line) => `Line ${String(line)}`,
  add: "Add line",
  remove: (line) => `Remove line ${String(line)}`,
  moveUp: (line) => `Move line ${String(line)} up`,
  moveDown: (line) => `Move line ${String(line)} down`,
  total: "Total",
  empty: "No lines yet.",
  moved: (line, to) => `Line ${String(line)} moved to position ${String(to)}.`,
  readOnly: "the lines can't be changed here",
  noLine: (line) => `there's no line ${line}`,
  first: (line) => `line ${String(line)} is already the first`,
  last: (line) => `line ${String(line)} is already the last`,
}

export const linesLabelsEs: LinesLabels = {
  line: (line) => `Línea ${String(line)}`,
  add: "Añadir línea",
  remove: (line) => `Quitar la línea ${String(line)}`,
  moveUp: (line) => `Subir la línea ${String(line)}`,
  moveDown: (line) => `Bajar la línea ${String(line)}`,
  total: "Total",
  empty: "Aún no hay líneas.",
  moved: (line, to) => `Línea ${String(line)} movida a la posición ${String(to)}.`,
  readOnly: "las líneas no se pueden cambiar aquí",
  noLine: (line) => `no hay línea ${line}`,
  first: (line) => `la línea ${String(line)} ya es la primera`,
  last: (line) => `la línea ${String(line)} ya es la última`,
}
