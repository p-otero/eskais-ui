import { readFileSync } from "node:fs"
import { expect, test } from "vitest"

import { eskaisLinter } from "./helpers/eskais-lint"

const { lint } = eskaisLinter("eskais-icon-button-rule-")
const flagged = (source: string) => {
  const diagnostics = lint({ "eskais/icon-button-needs-label": "error" }, source)
  return () => diagnostics().map(({ line, message }) => [line, message.includes("without a name") ? "name" : "size"])
}

const flagsIconOnly = flagged(`import { XIcon } from "lucide-react"
export const a = <Button><XIcon /></Button>
export const b = <Toggle size="icon"><BoldIcon /></Toggle>
export const c = (
  <ui.Button variant="ghost">
    <Icon icon={XIcon} label="Close" />
  </ui.Button>
)`)
test("flags an icon-only Button or Toggle with no name", () => {
  expect(flagsIconOnly()).toEqual([
    [2, "name"],
    [3, "name"],
    [5, "name"],
  ])
})

const flagsNamedIcon = [
  flagged(`export const a = <Button aria-label="Close"><XIcon /></Button>`),
  flagged(`export const a = (
  <Button aria-label="Copy" className="size-6">
    {copied ? <CheckIcon /> : <CopyIcon />}
  </Button>
)`),
] as const
test("flags a named icon-only Button without the icon size, which would show no tooltip", () => {
  expect(flagsNamedIcon[0]()).toEqual([[1, "size"]])
  expect(flagsNamedIcon[1]()).toEqual([[2, "size"]])
})

const allowsIconButtons = flagged(`export const ok = (
  <>
    <Button size="icon" aria-label="Close"><XIcon /></Button>
    <Toggle size="icon" aria-label="Bold"><BoldIcon /></Toggle>
    <Button size={size} aria-label="Copy"><CopyIcon /></Button>
    <Button aria-label="Archive" tooltip={false}><ArchiveIcon /></Button>
    <Button><PlusIcon /> Add</Button>
    <Button>{label}</Button>
    <Button {...props}><XIcon /></Button>
    <Button size="icon" aria-labelledby="title"><XIcon /></Button>
    <Button size="icon" aria-label="Close" tooltip="Closes the panel"><XIcon /></Button>
  </>
)`)
test("allows icon buttons with size and label, text buttons, and opt-outs", () => {
  expect(allowsIconButtons()).toEqual([])
})

const allowsControlThat = flagged(`export const ok = (
  <>
    <ControlTooltip label="Next"><Button aria-label="Next"><ChevronRightIcon /></Button></ControlTooltip>
    <TooltipTrigger render={<Button aria-label="Copy"><CopyIcon /></Button>} />
  </>
)`)
test("allows a control that already sits in a tooltip", () => {
  expect(allowsControlThat()).toEqual([])
})

const acceptsDisableComment = flagged(`export const a = (
  // oxlint-disable-next-line eskais/icon-button-needs-label -- the visible label sits beside it
  <Button aria-label="Close"><XIcon /></Button>
)`)
test("accepts a disable comment with a reason", () => {
  expect(acceptsDisableComment()).toEqual([])
})

test("ships in the consumers' lint-rules config, and the repo enables it", () => {
  const consumer = JSON.parse(readFileSync("registry/rules/eskais-ui.oxlintrc.json", "utf8")) as {
    jsPlugins: string[]
    rules: Record<string, unknown>
  }
  expect(consumer.jsPlugins).toContain("./eskais-oxlint-plugin.js")
  expect(consumer.rules["eskais/icon-button-needs-label"]).toBe("error")
  const registry = JSON.parse(readFileSync("registry.json", "utf8")) as {
    items: { name: string; files: { path: string; target?: string }[] }[]
  }
  const item = registry.items.find((entry) => entry.name === "lint-rules")
  expect(item?.files).toContainEqual({
    path: "registry/rules/eskais-oxlint-plugin.js",
    type: "registry:file",
    target: "~/eskais-oxlint-plugin.js",
  })
  const repo = JSON.parse(readFileSync(".oxlintrc.json", "utf8")) as { rules: Record<string, unknown> }
  expect(repo.rules["eskais/icon-button-needs-label"]).toBe("error")
})
