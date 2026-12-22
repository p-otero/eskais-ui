"use client"

import { valueAt, valuesOver } from "@eskais/app-sdk/blocks"
import { useDataLayer } from "@eskais/app-sdk/react"
import { useWatch } from "react-hook-form"

import { useFormInstance } from "@/components/ui/form"
import type { Column } from "@/components/ui/resource-line-cell"
import { isRecord } from "@/lib/narrow"

type LineRule = { hidden: boolean; readOnly: boolean }

type LineRulesOptions = {
  name: string
  columns: readonly Column[]
  /** The saved record under the form's values. */
  record: unknown
}

/**
 * What each line hides and locks, asked with its own values and those of the form it's in. Only an answer that changes
 * renders the lines again.
 */
function useLineRules({ name, columns, record }: LineRulesOptions) {
  const form = useFormInstance()
  const { session } = useDataLayer()
  const ruleOf = (column: Column, line: unknown, all: unknown): LineRule => {
    const values = isRecord(line) ? line : {}
    const over = valuesOver(all, record)
    const asked = { row: undefined, values, session, record: isRecord(over) ? over : {} }
    return { hidden: column.hidden(values, asked), readOnly: column.readOnly(undefined, asked) }
  }
  const rules: Readonly<Record<string, readonly LineRule[]>> = useWatch({
    control: form.control,
    compute: (all: unknown) => {
      const held = valueAt(all, name)
      const lines: unknown[] = Array.isArray(held) ? held : []
      // Spec: the last one is an empty line's, for a column no line is there to ask for.
      return Object.fromEntries(
        columns.map((column) => [column.key, [...lines, {}].map((line) => ruleOf(column, line, all))]),
      )
    },
  })
  const at = (column: Column, index: number) => rules[column.key]?.[index] ?? rules[column.key]?.at(-1)
  return {
    /** The columns some line shows, or an empty one would. */
    shown: columns.filter((column) => rules[column.key]?.some((rule) => !rule.hidden) !== false),
    isHidden: (column: Column, index: number) => at(column, index)?.hidden === true,
    isReadOnly: (column: Column, index: number) => at(column, index)?.readOnly === true,
    /** A line that isn't in the form yet: an agent's. */
    isHiddenIn: (column: Column, line: unknown) => ruleOf(column, line, form.getValues()).hidden,
  }
}

export { useLineRules }
