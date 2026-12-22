import { describe, expect, test } from "vitest"

import { migrateLabels } from "../../src/cli/migrate-labels.ts"

describe("migrateLabels", () => {
  test("asks useLabels for the records' labels, with the resource where it was given, and lists a feature's section", () => {
    const source = [
      'import { useLabels } from "@eskais/app-sdk/react"',
      "const labels = useLabels()",
      "const taskLabels = useLabels(tasks)",
      "const late = labels.work.availableIn(3, locale)",
    ].join("\n")
    const { source: migrated, notes } = migrateLabels(source)
    expect(migrated).toBe(
      [
        'import { useLabels } from "@eskais/app-sdk/react"',
        'import { dataLabelsOf } from "@eskais/app-sdk"',
        "const labels = useLabels(dataLabelsOf)",
        "const taskLabels = useLabels(dataLabelsOf, tasks)",
        "const late = labels.work.availableIn(3, locale)",
      ].join("\n"),
    )
    expect(notes).toEqual([{ line: 4, message: expect.stringContaining("useLabels(workLabelsOf)") as unknown }])
  })

  test("takes labels out of useDataLayer() into useLabels(dataLabelsOf)", () => {
    const source = [
      'import { useDataLayer } from "@eskais/app-sdk/react"',
      "function Save() {",
      "  const { labels, locale } = useDataLayer()",
      "  return labels.save + labels.history.title",
      "}",
    ].join("\n")
    const { source: migrated, notes } = migrateLabels(source)
    expect(migrated).toBe(
      [
        'import { useDataLayer, useLabels } from "@eskais/app-sdk/react"',
        'import { dataLabelsOf } from "@eskais/app-sdk"',
        "function Save() {",
        "  const { locale } = useDataLayer()",
        "  const labels = useLabels(dataLabelsOf)",
        "  return labels.save + labels.history.title",
        "}",
      ].join("\n"),
    )
    expect(notes).toEqual([{ line: 4, message: expect.stringContaining("useLabels(historyLabelsOf)") as unknown }])
  })

  test("leaves 0.13's calls as they are", () => {
    const source = [
      'import { historyLabelsOf } from "@eskais/app-sdk"',
      'import { useLabels, useResourceLayer } from "@eskais/app-sdk/react"',
      "const { labels } = useResourceLayer(tasks)",
      "const history = useLabels(historyLabelsOf, tasks)",
    ].join("\n")
    expect(migrateLabels(source)).toEqual({ source, notes: [] })
  })
})
