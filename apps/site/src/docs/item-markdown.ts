import { categoryOf } from "../content/categories"
import { itemNotes } from "../content/items"
import { alwaysInstalled, themeRole } from "../content/theme-items"
import { shadcnAdd, shadcnAddWithRegistry } from "../package-manager"
import { pageOfItem } from "../pages"
import { componentPath, markdownPath } from "../paths"
import { findItem, type RegistryItem } from "../registry"
import { siteOrigin } from "../site"
import { blocks, bullets, fence, inlineCode, plain, table } from "../seo/markdown"
import { importSnippet } from "./api-section"
import type { ExampleFile } from "./example-sources"
import type { ItemDetails } from "./item-details"

const markdownUrl = (route: string) => `${siteOrigin}${markdownPath(route)}`

const addCommand = (name: string) => shadcnAdd("npm", `@eskais/${name}`)

const components = (details: ItemDetails) => details.modules.flatMap((module) => module.api.components)

const unique = (names: string[]) => [...new Set(names)]

function propsMarkdown(details: ItemDetails) {
  const sections = components(details).map((component) => {
    const rows = component.props.map((prop) => [
      inlineCode(prop.name) + (prop.optional ? "" : " (required)"),
      inlineCode(prop.type),
      prop.defaultValue ? inlineCode(prop.defaultValue) : "",
      plain(prop.description ?? ""),
    ])
    const inherits = component.inherits.map(
      (inherit) =>
        (inherit.href ? `every prop of [${inherit.label}](${inherit.href})` : inlineCode(inherit.label)) +
        (inherit.omitted?.length ? ` except ${inherit.omitted.join(", ")}` : ""),
    )
    return blocks(
      `### ${component.name}`,
      rows.length > 0 && table(["Prop", "Type", "Default", "Description"], rows),
      inherits.length > 0 && `${rows.length > 0 ? "Also takes" : "Takes"} ${inherits.join(", ")}.`,
      rows.length === 0 && inherits.length === 0 && "No props.",
    )
  })
  const names = components(details).map((component) => component.name)
  const others = unique(details.modules.flatMap((module) => module.api.exports)).filter((name) => !names.includes(name))
  const types = unique(details.modules.flatMap((module) => module.api.types))
  return blocks(
    sections.length === 0 && "This item exports functions and types rather than components.",
    ...sections,
    (others.length > 0 || types.length > 0) &&
      blocks("### Other exports", [...others, ...types.map((name) => `type ${name}`)].map(inlineCode).join(", ")),
  )
}

const actionsList = (details: ItemDetails) =>
  (details.agentActions ?? []).map(
    ({ primitive, actions }) => `${inlineCode(primitive)}: ${actions.map(inlineCode).join(", ")}`,
  )

function agentMarkdown(item: RegistryItem, details: ItemDetails) {
  const note = itemNotes[item.name]?.agent
  const listed = actionsList(details)
  return blocks(
    note && plain(note),
    listed.length > 0 &&
      blocks(
        "Actions its primitives offer agents (WebMCP tools through UI SDK's agent bridge), by primitive:",
        bullets(listed),
      ),
    "Every UI SDK part it renders is also in `agent.snapshot()`, with its accessible name and the actions UI SDK gives it (`press`, `setValue`, `open`…).",
  )
}

function dependenciesMarkdown(details: ItemDetails) {
  const packages = details.install?.packages ?? details.dependencies
  const themes = details.install?.themes ?? []
  const items = details.registryDependencies
    .map((dependency) => dependency.replace("@eskais/", ""))
    .filter((name) => !alwaysInstalled.has(name) && !themes.includes(name))
  const total = details.install && details.install.items > 1 ? details.install : undefined
  return bullets([
    ...(items.length > 0 ? [`Brings along: ${items.map(inlineCode).join(", ")}`] : []),
    ...(themes.length > 0
      ? [`Adds CSS to your stylesheet: ${themes.map((name) => `${inlineCode(name)}, ${themeRole(name)}`).join("; ")}`]
      : []),
    ...(total ? [`Installs ${String(total.items)} items and ${String(total.files)} files in all`] : []),
    ...(packages.length > 0
      ? [`npm packages, with those of the items it brings: ${packages.map(inlineCode).join(", ")}`]
      : []),
  ])
}

function relatedMarkdown(names: readonly string[]) {
  return bullets(
    names.flatMap((name) => {
      const page = pageOfItem(name)
      return page ? [`[${findItem(name)?.title ?? name}](${markdownUrl(page.route)})`] : []
    }),
  )
}

type AdapterDocs = { item: RegistryItem; docs?: string | undefined }

function adaptersMarkdown(item: RegistryItem, adapters: readonly AdapterDocs[]) {
  if (adapters.length === 0) return undefined
  return blocks(
    "## Adapters",
    `Each adapter is an item of its own that brings ${item.name} along. Install only the ones your backend needs.`,
    ...adapters.map((adapter) =>
      blocks(
        `### ${adapter.item.title ?? adapter.item.name}`,
        adapter.item.description && plain(adapter.item.description),
        fence(addCommand(adapter.item.name), "bash"),
        adapter.docs,
      ),
    ),
  )
}

type ItemMarkdownInput = {
  item: RegistryItem
  details: ItemDetails
  examples: readonly ExampleFile[]
  adapters: readonly AdapterDocs[]
}

/** A component page as Markdown, from the same registry item, notes, API and example source as its HTML. */
function itemMarkdown({ item, details, examples, adapters }: ItemMarkdownInput) {
  const notes = itemNotes[item.name]
  const route = componentPath(item.name)
  const snippet = importSnippet(details.modules, item.name)
  const exampleItems = [...new Set([...(notes?.exampleAdapters ?? []), ...(details.exampleNeeds?.items ?? [])])]
  const examplePackages = details.exampleNeeds?.packages ?? []
  return blocks(
    `# ${item.title ?? item.name}`,
    item.description && `> ${plain(item.description.replace(/\n/g, " "))}`,
    bullets([
      ...(categoryOf(item.name) ? [`Category: ${categoryOf(item.name)}`] : []),
      `Page: ${siteOrigin}${route}/`,
      `Registry item: ${inlineCode(`@eskais/${item.name}`)}`,
    ]),
    "## Installation",
    fence(shadcnAddWithRegistry("npm", `@eskais/${item.name}`), "bash"),
    "The first line adds the `@eskais` registry to `components.json` and is safe to repeat.",
    dependenciesMarkdown(details),
    exampleItems.length > 0 &&
      blocks(
        `The example also uses ${exampleItems.join(", ")}, which this item doesn't bring:`,
        fence(shadcnAdd("npm", exampleItems.map((name) => `@eskais/${name}`).join(" ")), "bash"),
      ),
    examplePackages.length > 0 &&
      `It also imports ${examplePackages.map(inlineCode).join(", ")}, which you install yourself.`,
    adaptersMarkdown(item, adapters),
    "## Usage",
    snippet && fence(snippet, "tsx"),
    notes?.usage && plain(notes.usage),
    details.docs,
    examples.length > 0 && "## Example",
    ...examples.map((file) => blocks(`${inlineCode(file.title)}:`, fence(file.code, file.language))),
    "## API reference",
    propsMarkdown(details),
    notes?.a11y && notes.a11y.length > 0 && blocks("## Accessibility", bullets(notes.a11y.map(plain))),
    "## Agent actions",
    agentMarkdown(item, details),
    notes?.related && notes.related.length > 0 && blocks("## Related", relatedMarkdown(notes.related)),
  )
}

function propsSummary(details: ItemDetails) {
  return components(details).map((component) => {
    const props = component.props.map((prop) => `${prop.name}${prop.optional ? "?" : ""}`)
    const inherits = component.inherits.map((inherit) => inherit.label)
    const parts = [...props, ...(inherits.length > 0 ? [`…${inherits.join(", ")}`] : [])]
    return `${component.name}: ${parts.length > 0 ? parts.join(", ") : "no props"}`
  })
}

/** A component page for `llms-full.txt`: no example source and the props as a list, with a link to the full `.md`. */
function itemSummaryMarkdown(item: RegistryItem, details: ItemDetails) {
  const props = propsSummary(details)
  const actions = actionsList(details)
  const notes = itemNotes[item.name]
  return blocks(
    `# ${item.title ?? item.name}`,
    item.description && `> ${plain(item.description.replace(/\n/g, " "))}`,
    `Full page with its example and API table: ${markdownUrl(componentPath(item.name))}`,
    fence(addCommand(item.name), "bash"),
    importSnippet(details.modules, item.name) && fence(importSnippet(details.modules, item.name), "tsx"),
    notes?.usage && plain(notes.usage),
    details.docs,
    props.length > 0 && blocks("Props:", bullets(props)),
    (actions.length > 0 || notes?.agent) &&
      blocks("Agent actions:", actions.length > 0 && bullets(actions), notes?.agent && plain(notes.agent)),
  )
}

/** What "Copy for agent" puts on the clipboard for a component: how to add it, its props, its actions, its docs. */
function itemBrief(item: RegistryItem, details: ItemDetails) {
  const route = componentPath(item.name)
  const props = propsSummary(details)
  const actions = actionsList(details)
  const note = itemNotes[item.name]?.agent
  return blocks(
    `# ${item.title ?? item.name} (Eskais UI)`,
    item.description && plain(item.description),
    blocks("Install:", fence(shadcnAddWithRegistry("npm", `@eskais/${item.name}`), "bash")),
    props.length > 0 && blocks("Props:", bullets(props)),
    (actions.length > 0 || note) &&
      blocks("Agent actions:", actions.length > 0 && bullets(actions), note && plain(note)),
    `Full docs as Markdown: ${markdownUrl(route)}`,
  )
}

export { itemBrief, itemMarkdown, itemSummaryMarkdown, markdownUrl }
export type { AdapterDocs }
