import { readFileSync } from "node:fs"
import { join } from "node:path"

import * as appSdk from "@eskais/app-sdk"
import * as appSdkReact from "@eskais/app-sdk/react"
import * as appSdkFiles from "@eskais/app-sdk/files"
import * as appSdkFilesReact from "@eskais/app-sdk/files/react"
import * as appSdkLive from "@eskais/app-sdk/live"
import * as appSdkLiveReact from "@eskais/app-sdk/live/react"
import * as appSdkHistory from "@eskais/app-sdk/history"
import * as appSdkHistoryReact from "@eskais/app-sdk/history/react"
import * as appSdkFeatures from "@eskais/app-sdk/features"
import * as appSdkFeaturesReact from "@eskais/app-sdk/features/react"
import * as appSdkSettings from "@eskais/app-sdk/settings"
import * as appSdkSettingsReact from "@eskais/app-sdk/settings/react"
import * as appSdkAuth from "@eskais/app-sdk/auth"
import * as appSdkAuthReact from "@eskais/app-sdk/auth/react"
import * as appSdkBlocks from "@eskais/app-sdk/blocks"
import * as appSdkBlocksReact from "@eskais/app-sdk/blocks/react"
import * as reactQuery from "@tanstack/react-query"
import * as tanstackRouter from "@tanstack/react-router"
import * as agent from "@ui-sdk/react/agent"
import * as alertDialog from "@ui-sdk/react/alert-dialog"
import * as asyncOptions from "@ui-sdk/react/async-options"
import * as field from "@ui-sdk/react/field"
import * as triggerMenu from "@ui-sdk/react/trigger-menu"
import * as lucide from "lucide-react"
import * as react from "react"
import * as reactHookForm from "react-hook-form"
import { expect, test } from "vitest"

import registry from "../registry.json"

const SIDEBAR = "sidebar"

const root = join(import.meta.dirname, "..")
const sources = registry.items.flatMap((item) =>
  (item.files ?? []).map((file) => readFileSync(join(root, file.path), "utf8")),
)

const exported = new Set<string>()
for (const source of sources) {
  for (const [, list = ""] of source.matchAll(/export\s*(?:type\s*)?\{([^}]*)\}/g))
    for (const part of list.split(",")) {
      const name = part
        .trim()
        .split(/\s+as\s+/)
        .pop()
        ?.replace(/^type\s+/, "")
      if (name) exported.add(name)
    }
  for (const [, name = ""] of source.matchAll(/export\s+(?:async\s+)?(?:function|const|class|type|interface)\s+(\w+)/g))
    exported.add(name)
}

const external = new Set([
  ...[
    lucide,
    react,
    reactHookForm,
    reactQuery,
    tanstackRouter,
    appSdk,
    appSdkReact,
    appSdkFiles,
    appSdkFilesReact,
    appSdkLive,
    appSdkLiveReact,
    appSdkHistory,
    appSdkHistoryReact,
    appSdkFeatures,
    appSdkFeaturesReact,
    appSdkSettings,
    appSdkSettingsReact,
    appSdkAuth,
    appSdkAuthReact,
    appSdkBlocks,
    appSdkBlocksReact,
    agent,
    alertDialog,
    asyncOptions,
    field,
    triggerMenu,
  ].flatMap((module) => Object.keys(module)),
  ...Object.getOwnPropertyNames(globalThis),
])
const sampleNames = new Set([
  "AppTopbar",
  "GlobalSearch",
  "UserMenu",
  "ArkType",
  "createSet",
  "WebSocketServer",
  "OrderScreen",
  "EntryScreen",
])

const identifier = /(?<![\w.$-])(?:[A-Z][a-z0-9]+[A-Z]\w*|use[A-Z]\w*|create[A-Z]\w*)\b/g

function namesIn(text: string) {
  return [...text.matchAll(/`([^`]+)`/g)].flatMap(([, span = ""]) =>
    [...span.matchAll(identifier)].map(([name]) => name),
  )
}

const docs = [
  ...registry.items.map((item) => ({
    where: item.name,
    text: `${item.description ?? ""} ${"docs" in item ? String(item.docs) : ""}`,
  })),
  { where: "skills/eskais-ui/SKILL.md", text: readFileSync(join(root, "skills/eskais-ui/SKILL.md"), "utf8") },
]

test("the scan finds the registry's exports", () => {
  expect(exported).toContain("useVirtualRows")
  expect(exported).toContain("SidebarTrigger")
})

test("item docs and the skill name only exports that exist", () => {
  const missing = docs.flatMap(({ where, text }) =>
    namesIn(text)
      .filter((name) => !exported.has(name) && !external.has(name) && !sampleNames.has(name))
      .map((name) => `${where}: ${name}`),
  )
  expect([...new Set(missing)]).toEqual([])
})

test("SidebarTrigger's docs describe what it does on narrow screens", () => {
  const sidebar = registry.items.find((item) => item.name === SIDEBAR)
  const text = sidebar && "docs" in sidebar ? String(sidebar.docs) : ""
  expect(text).not.toMatch(/renders nothing/)
  expect(text).toMatch(/On narrow screens it opens the Sidebar's drawer/)
})
