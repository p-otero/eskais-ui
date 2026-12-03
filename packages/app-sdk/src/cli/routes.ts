/** One resource whose screens get file routes: its export name and its route segments. */
export type RouteResource = { name: string; base: string; create: string; edit: string }

export type RoutesOptions = {
  resources: readonly RouteResource[]
  /** The module that exports the resources: `@/resources`. */
  from: string
  /** The module that exports `resourceRoute`. Default `@/components/ui/resource-routes`. */
  routesModule?: string
}

export type RouteFile = { path: string; content: string }

const quote = (text: string) => JSON.stringify(text)

function file(path: string, route: string, screen: string, resource: RouteResource, options: RoutesOptions): RouteFile {
  const routesModule = options.routesModule ?? "@/components/ui/resource-routes"
  const content = [
    `import { createFileRoute } from "@tanstack/react-router"`,
    "",
    `import { resourceRoute } from ${quote(routesModule)}`,
    `import { ${resource.name} } from ${quote(options.from)}`,
    "",
    `export const Route = createFileRoute(${quote(route)})(resourceRoute.${screen}(${resource.name}))`,
    "",
  ].join("\n")
  return { path, content }
}

/**
 * The four file routes of each resource for TanStack Router's file-based routing, one line each: the list, the
 * create form, a record and its edit form, at real paths (`/customers`, `/customers/new`, `/customers/$id`,
 * `/customers/$id/edit`).
 */
export function routeFiles(options: RoutesOptions): RouteFile[] {
  return options.resources.flatMap((resource) => {
    const base = resource.base.replace(/^\/+|\/+$/gu, "")
    return [
      file(`${base}/index.tsx`, `/${base}/`, "list", resource, options),
      file(`${base}/${resource.create}.tsx`, `/${base}/${resource.create}`, "create", resource, options),
      file(`${base}/$id/index.tsx`, `/${base}/$id/`, "detail", resource, options),
      file(`${base}/$id/${resource.edit}.tsx`, `/${base}/$id/${resource.edit}`, "edit", resource, options),
    ]
  })
}

const identifier = /^[A-Za-z_$][\w$]*$/u
const segment = /^[\w-]+(?:\/[\w-]+)*$/u

/**
 * Reads `customers` or `customers:clientes:nuevo:editar` (export, then base, create and edit segments). Throws a
 * `RangeError` that says what's wrong.
 */
export function parseResource(spec: string): RouteResource {
  const [name = "", base = name, create = "new", edit = "edit"] = spec.split(":")
  if (!identifier.test(name)) throw new RangeError(`"${name}" isn't an export name.`)
  for (const part of [base, create, edit])
    if (!segment.test(part)) throw new RangeError(`"${part}" isn't a route segment.`)
  return { name, base, create, edit }
}
