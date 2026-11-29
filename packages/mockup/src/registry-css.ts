import type { RegistryItem } from "./registry-sources"

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const COLOR = /^(?:hsl|rgb|#|oklch)/

function declarations(vars: Record<string, string>): string {
  return Object.entries(vars)
    .map(([name, value]) => `  --${name.replace(/^--/, "")}: ${value};\n`)
    .join("")
}

function rules(css: Record<string, unknown>): string {
  return Object.entries(css)
    .map(([key, value]) => {
      if (key.startsWith("@import") || key.startsWith("@plugin")) return ""
      if (typeof value === "string") return value === "" ? `${key};\n` : `${key}: ${value};\n`
      if (!isRecord(value)) return ""
      return Object.keys(value).length === 0 && key.startsWith("@") ? `${key};\n` : `${key} {\n${rules(value)}}\n`
    })
    .join("")
}

function themeColors(vars: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(vars)
      .filter(([, value]) => COLOR.test(value))
      .map(([name]) => [`color-${name}`, `var(--${name})`]),
  )
}

/**
 * What `shadcn add` would write into the stylesheet for a fetched item: its cssVars and css, such as an animation's
 * keyframes. The project's own values win. Imports and plugins wait for the install, as the project may lack them.
 */
export function itemStylesheet(item: RegistryItem): string {
  const { theme = {}, light = {}, dark = {} } = item.cssVars ?? {}
  const inline = { ...themeColors({ ...light, ...dark }), ...theme }
  return [
    Object.keys(inline).length === 0 ? "" : `@theme default inline {\n${declarations(inline)}}\n`,
    Object.keys(light).length === 0 ? "" : `@layer theme {:root {\n${declarations(light)}}}\n`,
    Object.keys(dark).length === 0 ? "" : `@layer theme {.dark {\n${declarations(dark)}}}\n`,
    rules(item.css ?? {}),
  ].join("")
}

type IconLibrary = { attribute: string; from: string; wrap: boolean }

const ICON_LIBRARIES: Record<string, IconLibrary> = {
  lucide: { attribute: "lucide", from: "lucide-react", wrap: false },
  tabler: { attribute: "tabler", from: "@tabler/icons-react", wrap: false },
  phosphor: { attribute: "phosphor", from: "@phosphor-icons/react", wrap: false },
  remixicon: { attribute: "remixicon", from: "@remixicon/react", wrap: false },
  hugeicons: { attribute: "hugeicons", from: "@hugeicons/core-free-icons", wrap: true },
}

const PLACEHOLDER = /<IconPlaceholder\b([^>]*?)\/>/g
const PLACEHOLDER_IMPORT = /^import\s*\{\s*IconPlaceholder\s*\}\s*from\s*["'][^"']+["'];?[ \t]*\r?\n/m

/** shadcn/ui's items name their icons in every library; `shadcn add` keeps the one components.json chose. */
export function resolveIcons(source: string, library: string | null): string {
  const chosen = ICON_LIBRARIES[library ?? "lucide"]
  if (chosen === undefined || !source.includes("<IconPlaceholder")) return source
  const names = new Set<string>()
  const body = source.replaceAll(PLACEHOLDER, (match: string, attributes: string) => {
    const name = new RegExp(`\\b${chosen.attribute}="([\\w$]+)"`).exec(attributes)?.[1]
    if (name === undefined) return match
    names.add(name)
    const rest = attributes.replaceAll(new RegExp(`\\s+(?:${Object.keys(ICON_LIBRARIES).join("|")})="[^"]*"`, "g"), "")
    return chosen.wrap ? `<HugeiconsIcon icon={${name}} strokeWidth={2}${rest}/>` : `<${name}${rest}/>`
  })
  const imports = [
    `import { ${[...names].toSorted().join(", ")} } from "${chosen.from}"`,
    ...(chosen.wrap ? ['import { HugeiconsIcon } from "@hugeicons/react"'] : []),
  ].join("\n")
  return body.replace(PLACEHOLDER_IMPORT, () => `${imports}\n`)
}
