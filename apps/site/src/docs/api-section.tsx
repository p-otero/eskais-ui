import { Badge } from "@/components/ui/badge"
import { Link } from "@/components/ui/link"

import { itemNotes } from "../content/items"
import type { ItemDetails } from "./item-details"
import { Code, DocTable, H3, P } from "./prose"

function importPath(path: string) {
  const file = path.replace(/\.(tsx?|css)$/, "")
  if (file.startsWith("registry/ui/")) return `@/components/ui/${file.slice("registry/ui/".length)}`
  if (file.startsWith("registry/lib/")) return `@/lib/${file.slice("registry/lib/".length)}`
  if (file.startsWith("registry/blocks/")) return `@/components/${file.slice("registry/blocks/".length)}`
  return file
}

const moduleName = (path: string) =>
  path
    .replace(/\.(tsx?|css)$/, "")
    .split("/")
    .at(-1)

function importLine(path: string, names: readonly string[]) {
  const list = names.join(", ")
  return list.length > 70
    ? `import {\n${names.map((name) => `  ${name},`).join("\n")}\n} from "${importPath(path)}"`
    : `import { ${list} } from "${importPath(path)}"`
}

/**
 * What to import: the module named like the item, or the modules its notes name, when they export anything, else each
 * module's names that no earlier module already gave. The API reference lists the rest.
 */
function importSnippet(modules: ItemDetails["modules"], item?: string) {
  const mainNames = (item === undefined ? undefined : itemNotes[item]?.imports) ?? [item]
  const main = modules.filter((module) => mainNames.includes(moduleName(module.path)) && module.api.exports.length > 0)
  if (main.length > 0) return main.map((module) => importLine(module.path, module.api.exports)).join("\n")
  const seen = new Set<string>()
  return modules
    .map((module) => {
      const names = module.api.exports.filter((name) => !seen.has(name))
      for (const name of names) seen.add(name)
      return names.length > 0 ? importLine(module.path, names) : ""
    })
    .filter(Boolean)
    .join("\n")
}

const unique = (names: string[]) => [...new Set(names)]

const tocParts = 3

function ApiSection({ modules }: Pick<ItemDetails, "modules">) {
  const components = modules.flatMap((module) => module.api.components)
  const otherExports = unique(
    modules.flatMap((module) =>
      module.api.exports.filter((name) => !components.some((component) => component.name === name)),
    ),
  )
  const types = unique(modules.flatMap((module) => module.api.types))
  const inToc = components.length <= tocParts
  return (
    <div className="flex flex-col gap-group">
      {components.length === 0 && (
        <P className="text-muted-foreground">This item exports functions and types rather than components.</P>
      )}
      {components.map((component) => (
        <div key={component.name} className="flex flex-col gap-items">
          <H3 id={`api-${component.name.toLowerCase()}`} toc={inToc}>
            {component.name}
          </H3>
          {component.props.length > 0 && (
            <DocTable
              label={`${component.name} props`}
              head={["Prop", "Type", "Default"]}
              rows={component.props.map((prop) => [
                <span key="name" className="flex flex-col gap-inline">
                  <Code className="w-fit font-medium">{prop.name}</Code>
                  {!prop.optional && (
                    <Badge tone="info" className="w-fit">
                      required
                    </Badge>
                  )}
                  {prop.description && (
                    <span className="max-w-xs text-caption text-muted-foreground">{prop.description}</span>
                  )}
                </span>,
                <code key="type" className="font-mono text-caption break-words text-muted-foreground">
                  {prop.type}
                </code>,
                prop.defaultValue ? (
                  <Code key="default">{prop.defaultValue}</Code>
                ) : (
                  <span key="default" className="text-muted-foreground">
                    –
                  </span>
                ),
              ])}
            />
          )}
          {component.inherits.length > 0 && (
            <p className="text-body-sm text-muted-foreground">
              {component.props.length > 0 ? "Also takes " : "Takes "}
              {component.inherits.map((inherit, index) => (
                <span key={inherit.label}>
                  {index > 0 && ", "}
                  {inherit.href ? (
                    <Link href={inherit.href} external>
                      every prop of {inherit.label}
                    </Link>
                  ) : (
                    <Code>{inherit.label}</Code>
                  )}
                  {inherit.omitted?.length ? ` except ${inherit.omitted.join(", ")}` : ""}
                </span>
              ))}
              .
            </p>
          )}
          {component.props.length === 0 && component.inherits.length === 0 && (
            <p className="text-body-sm text-muted-foreground">No props.</p>
          )}
        </div>
      ))}
      {(otherExports.length > 0 || types.length > 0) && (
        <div className="flex flex-col gap-items">
          <H3 id="api-exports" toc={inToc}>
            Other exports
          </H3>
          <div className="flex flex-wrap gap-inline">
            {otherExports.map((name) => (
              <Code key={name}>{name}</Code>
            ))}
            {types.map((name) => (
              <Code key={name} className="text-muted-foreground">
                type {name}
              </Code>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export { ApiSection, importPath, importSnippet }
