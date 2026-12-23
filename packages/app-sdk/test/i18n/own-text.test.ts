import { readdirSync, readFileSync } from "node:fs"
import { join, relative, resolve } from "node:path"

import { describe, expect, test } from "vitest"
import { z } from "zod"

import { defineAction } from "../../src/action/action.ts"
import { RefusalSubject, refuseUnknown } from "../../src/core/refusal.ts"
import { PagePositionKind, ResourceAction } from "../../src/core/constants.ts"
import * as catalogParts from "../../src/i18n/catalog-en-parts.ts"
import { packageEnglish } from "../../src/i18n/current-locale.ts"
import { defineLocale, type MessageValues } from "../../src/i18n/define-locale.ts"
import { defineResource } from "../../src/resource/define-resource.ts"
import { readOnlyService } from "../../src/services/read-only-service.ts"
import { actorsName, attenuationAllows } from "../../src/session/actor.ts"
import { isRecord } from "../../src/core/guards.ts"
import { denied } from "../decisions.ts"
import { englishCatalog } from "./english-catalog.ts"
import { data } from "../../src/field/field-functions.ts"

const src = resolve(import.meta.dirname, "..", "..", "src")
const full = defineLocale("en", { base: englishCatalog })
const english = (key: string, values?: MessageValues) => full.t(key, values)

const parts: Record<string, unknown> = { ...catalogParts }

const within = (part: unknown, namespace: unknown): boolean =>
  part === namespace ||
  (isRecord(part) && isRecord(namespace) && Object.entries(part).every(([key, text]) => within(text, namespace[key])))

function sources(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) return sources(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

describe("a primitive imported alone, before anything asks for the whole catalog", () => {
  test("has none of it", () => {
    expect(packageEnglish.has("save")).toBe(false)
  })

  test("words its refusals as the catalog does", () => {
    const repos = defineResource<{ id: string }>()("repos", {
      one: "Repo",
      other: "Repos",
      service: readOnlyService({
        capabilities: { position: PagePositionKind.page },
        list: () => Promise.resolve({ items: [], total: 0 }),
        get: (id: string) => Promise.resolve({ id }),
      }),
      title: (row) => String(row.id),
      fields: {
        id: data(z.string()),
      },
    })
    expect(repos.check(ResourceAction.create)).toEqual(denied(english("refusals.readOnly")))
    expect(attenuationAllows({ readOnly: true }, "orders.refund", "Assistant", undefined)).toEqual({
      allowed: false,
      reason: english("governance.readOnlyAgent", { agent: "Assistant" }),
    })
    expect(actorsName([])).toBe(english("governance.someone"))
    expect(refuseUnknown(RefusalSubject.column, "x", undefined, ["To do", "Done"]).reason).toBe(
      english("refusals.choices", {
        reason: english("refusals.unknown", { kind: RefusalSubject.column, name: "x" }),
        choices: "To do, Done",
      }),
    )
    const archive = defineAction<{ id: string }>({
      id: "repos.archive",
      label: "Archive",
      run: () => Promise.resolve(),
    })
    expect(archive.label).toBe("Archive")
    expect(packageEnglish.has("save")).toBe(false)
  })
})

describe("each module words the package's texts from parts that hold them", () => {
  const files = sources(src).map((path) => ({ path, text: readFileSync(path, "utf8") }))
  const users = files.filter(({ text }) => /\bown(Text|Lookup)\(english, /.test(text))

  test.each(users.map(({ path, text }) => [relative(src, path), text] as const))("%s", (_file, text) => {
    const declared = /^const english = \{([^}]*)\}$/m.exec(text)?.[1]
    expect(declared).toBeDefined()
    const entries = (declared ?? "")
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry !== "")
    const namespaces = new Map(
      entries.map((entry) => {
        const [name = "", part = ""] = entry.split(": ")
        return [name, part] as const
      }),
    )
    const misplaced = [...namespaces].filter(
      ([name, part]) =>
        parts[part] === undefined || !within(parts[part], (englishCatalog as Record<string, unknown>)[name]),
    )
    expect(misplaced).toEqual([])
    const keys = [...text.matchAll(/\bown(?:Text|Lookup)\(english, (?:[\w.?]+, )?["`]([\w.]+?)(\.\$\{|["`])/g)]
    const outside = keys.map(([, key = ""]) => key).filter((key) => !namespaces.has(key.split(".")[0] ?? ""))
    expect(outside).toEqual([])
    const unknown = keys
      .filter(([, , end]) => end !== ".${")
      .map(([, key = ""]) => key)
      .filter((key) => !full.has(key))
    expect(unknown).toEqual([])
  })

  test("the parts are the catalog's own objects, or some of their entries", () => {
    const shown: unknown[] = Object.values(englishCatalog)
    const foreign = Object.entries(parts).filter(
      ([, part]) =>
        isRecord(part) && !within(part, englishCatalog) && !shown.some((namespace) => within(part, namespace)),
    )
    expect(foreign).toEqual([])
  })
})
