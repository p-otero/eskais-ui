import { isFunction } from "../core/guards.ts"
import { saidOf } from "../field/field-said.ts"
import type { AnyResource } from "../resource/resource.ts"
import { AppProblemCode, ProblemSeverity, type AppProblem } from "./check-app-problem.ts"

const parameter = /^(?:function\s*)?[\w$]*\s*\(\s*(\{[^}]*\}|[\w$]+)|^([\w$]+)\s*=>/u

function fieldsRead(source: string): string[] {
  const [, listed, single] = parameter.exec(source) ?? []
  const given = listed ?? single
  if (given === undefined) return []
  if (given.startsWith("{"))
    return given
      .slice(1, -1)
      .split(",")
      .map((part) => part.split(/[:=]/u)[0]?.trim() ?? "")
  const reads = new RegExp(String.raw`(?<![\w$.])${given.replaceAll("$", String.raw`\$`)}\??\.([\w$]+)`, "gu")
  return [...source.matchAll(reads)].map(([, name = ""]) => name)
}

const naming = ["title", "heading", "description"] as const

/**
 * What names a record and reads a field with a `can`: a function has no permission of its own, so everyone who reads
 * the name reads that field. It's read in the source, which misses a field reached through another function.
 */
export function protectedTitles(resource: AnyResource, problems: AppProblem[]): void {
  for (const option of naming) {
    const words: unknown = resource.options[option]
    if (!isFunction(words)) continue
    for (const name of new Set(fieldsRead(Function.prototype.toString.call(words)))) {
      const field = resource.fields[name]
      if (field === undefined || saidOf(field).can === undefined) continue
      problems.push({
        severity: ProblemSeverity.warning,
        code: AppProblemCode.protectedTitle,
        resource: resource.key,
        key: name,
        message: `${resource.key}'s ${option} reads ${name}, which has a \`can\`: everyone who reads the ${option} sees it`,
        suggestion: `write the ${option} with fields everyone who may open the record sees`,
      })
    }
  }
}
