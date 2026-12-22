import type { FieldCall } from "./terms.ts"
import type { FileWriter } from "./writer.ts"

export function callText(writer: FileWriter, { fn, first, options }: FieldCall): string {
  const all = [...first, ...(options.length === 0 ? [] : [`{ ${options.join(", ")} }`])]
  return `${writer.field(fn)}(${all.join(", ")})`
}
