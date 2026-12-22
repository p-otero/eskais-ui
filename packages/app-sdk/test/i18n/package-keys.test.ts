import { expect, test } from "vitest"

import { defineAction } from "../../src/action/action.ts"
import { packageEnglish } from "../../src/i18n/current-locale.ts"
import { std, stdField } from "../../src/i18n/standard.ts"

test("a primitive given the package's keys by meaning words them in English with no app language", () => {
  const archive = defineAction<{ id: string }>({
    id: "repos.archive",
    label: (_row, locale) => `${locale.t(std.cancel)} · ${locale.t(stdField.name)}`,
    run: () => Promise.resolve(),
  })
  expect(archive.label).toBe("Cancel · Name")
  expect(packageEnglish.t(std.export)).toBe("Export")
})
