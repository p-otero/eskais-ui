import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { render, screen } from "@testing-library/react"
import { expect, test } from "vitest"

import { AttachmentStrip, type Attachment } from "@/components/ui/attachments"
import { Button } from "@/components/ui/button"
import { CodeTabs } from "@/components/ui/code-tabs"
import { FilterBar } from "@/components/ui/filter-bar"
import { List, ListGroup, ListItem } from "@/components/ui/list-item"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

const uiDir = join(import.meta.dirname, "..", "registry", "ui")

test("a ListItem's row button keeps the registry slot", () => {
  render(
    <List aria-label="x">
      <ListItem id="a" title="A" onSelect={() => {}} />
    </List>,
  )
  expect(screen.getByRole("button", { name: "A" }).getAttribute("data-slot")).toBe("list-item-primary")
})

test("an option row and its group in a selectable List keep their slots", () => {
  const { container } = render(
    <List aria-label="x" defaultValue="a">
      <ListGroup label="Group">
        <ListItem id="a" title="A" />
      </ListGroup>
    </List>,
  )
  expect(screen.getByRole("option", { name: "A" }).getAttribute("data-slot")).toBe("list-item")
  expect(container.querySelector("[data-slot=list-group]")?.getAttribute("role")).toBe("group")
})

test("a Button part sets its slot through render and still hides the idle spinner; a trigger keeps button", () => {
  render(
    <>
      <Button render={(part) => <button {...part} data-slot="save-action" />}>Save</Button>
      <Tooltip>
        <TooltipTrigger render={<Button variant="outline" />}>Copy</TooltipTrigger>
        <TooltipContent>Copies it</TooltipContent>
      </Tooltip>
    </>,
  )
  const save = screen.getByRole("button", { name: "Save" })
  expect(save.getAttribute("data-slot")).toBe("save-action")
  expect(save.getAttribute("type")).toBe("button")
  expect(save.className).toContain("not-data-pending:[&>[data-show=pending]]:hidden")
  expect(screen.getByRole("button", { name: "Copy" }).getAttribute("data-slot")).toBe("button")
})

test("composed parts built on UI SDK buttons keep their slots", () => {
  const files: Attachment[] = [
    { id: "1", kind: "image", name: "a.png", src: "/a.png", alt: "A" },
    { id: "2", kind: "image", name: "b.png", src: "/b.png", alt: "B" },
    { id: "3", kind: "image", name: "c.png", src: "/c.png", alt: "C" },
  ]
  const { container } = render(
    <>
      <AttachmentStrip aria-label="Attachments" attachments={files} max={1} onOpen={() => {}} />
      <FilterBar label="Filters" isFiltered onReset={() => {}} labels={{ reset: "Reset" }} />
      <CodeTabs aria-label="Files" files={[{ title: "a.ts", code: "1", language: "ts" }]} />
    </>,
  )
  expect(container.querySelectorAll("button[data-slot=attachment-thumb]")).toHaveLength(1)
  expect(container.querySelector("button[data-slot=attachment-more]")).not.toBeNull()
  expect(screen.getByRole("button", { name: "Reset" }).getAttribute("data-slot")).toBe("filter-bar-reset")
  expect(container.querySelector("[data-slot=code-tabs]")).not.toBeNull()
})

type Imported = { name: string; local: string; from: string }

function importsOf(source: string): Imported[] {
  return [...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*"([^"]+)"/g)].flatMap(([, names = "", from = ""]) =>
    names
      .split(",")
      .map((specifier) => specifier.trim())
      .filter((specifier) => /^[A-Z]/.test(specifier))
      .map((specifier) => {
        const [name = "", local = name] = specifier.split(/\s+as\s+/)
        return { name, local, from }
      }),
  )
}

const uiFiles = readdirSync(uiDir).filter((name) => name.endsWith(".tsx"))
const sources = new Map(uiFiles.map((file) => [file, readFileSync(join(uiDir, file), "utf8")]))

// Spec: the parts of UI SDK and of our own primitives, and the components that pass their props on to one.
function partsIn(file: string, wrappers: ReadonlySet<string>) {
  const source = sources.get(file) ?? ""
  const parts = importsOf(source)
    .filter(
      ({ name, from }) =>
        from.startsWith("@ui-sdk/react/") || wrappers.has(`${from.replace("@/components/ui/", "")}.tsx ${name}`),
    )
    .map(({ local }) => local)
  for (const [, names = ""] of source.matchAll(/const\s*\{([^}]*)\}\s*=\s*createParts\(/g))
    parts.push(...names.split(",").flatMap((entry) => entry.split(":").pop()?.trim() || []))
  for (const [, name = ""] of source.matchAll(/const\s+(\w+)\s*=\s*createParts\(/g)) parts.push(name)
  for (const wrapper of wrappers) if (wrapper.startsWith(`${file} `)) parts.push(wrapper.slice(file.length + 1))
  return new Set(parts)
}

function partTags(source: string, parts: ReadonlySet<string>) {
  return [...source.matchAll(/<([A-Z][\w.]*)/g)]
    .filter(([, name = ""]) => parts.has(name) || parts.has(name.split(".")[0] ?? ""))
    .map((match) => ({ name: match[1] ?? "", tag: openingTag(source, match.index) }))
}

function componentsOf(source: string) {
  return [...source.matchAll(/^(?:export )?function ([A-Z]\w*)/gm)].map((match) => {
    const end = source.indexOf("\n}\n", match.index)
    return { name: match[1] ?? "", body: source.slice(match.index, end === -1 ? undefined : end) }
  })
}

function passesItsPropsOn(body: string, parts: ReadonlySet<string>) {
  return partTags(body, parts).some(
    ({ tag }) => /\{\.\.\.(props|rest|part)\}|\(props\)\}/.test(tag) && !/\srender=/.test(topLevelAttributes(tag)),
  )
}

function wrappersOfParts() {
  const wrappers = new Set<string>()
  let found = -1
  while (found !== wrappers.size) {
    found = wrappers.size
    for (const [file, source] of sources) {
      const parts = partsIn(file, wrappers)
      for (const { name, body } of componentsOf(source))
        if (passesItsPropsOn(body, parts)) wrappers.add(`${file} ${name}`)
      for (const [, names = ""] of source.matchAll(/^export \{([^}]*)\}/gm))
        for (const name of names.split(",").map((entry) => entry.trim()))
          if (parts.has(name)) wrappers.add(`${file} ${name}`)
    }
  }
  return wrappers
}

function openingTag(source: string, start: number) {
  let depth = 0
  let quote: string | null = null
  for (let index = start; index < source.length; index++) {
    const char = source[index]
    if (quote) {
      if (char === quote) quote = null
    } else if (char === "/" && source[index + 1] === "/") {
      index = source.indexOf("\n", index)
    } else if (char === '"' || char === "'" || char === "`") quote = char
    else if (char === "{") depth++
    else if (char === "}") depth--
    else if (char === ">" && depth === 0) return source.slice(start, index)
  }
  return source.slice(start)
}

function topLevelAttributes(tag: string) {
  let depth = 0
  let text = ""
  for (const char of tag) {
    if (char === "{") depth++
    if (depth === 0) text += char
    if (char === "}") depth--
  }
  return text
}

// Spec: its primitive gives it the same slot, so the prop changes nothing.
const keptSlots = new Set(["signature-pad.tsx: <SignaturePadClearRoot>"])

test("no registry file passes data-slot as a prop to a part, or to a component built on one", () => {
  const wrappers = wrappersOfParts()
  expect(wrappers).toContain("board.tsx BoardItem")
  const offenders = [...sources].flatMap(([file, source]) =>
    partTags(source, partsIn(file, wrappers))
      .filter(({ tag }) => /\sdata-slot=/.test(topLevelAttributes(tag)))
      .map(({ name }) => `${file}: <${name}>`),
  )
  expect(offenders.filter((offender) => !keptSlots.has(offender))).toEqual([])
})
