import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"

import { build, type ViteBuilder } from "vite"

import { aliases } from "./aliases.ts"
import { lastModified } from "./last-modified.ts"
import { readManifest, routeAssets } from "./route-chunks.ts"
import { drawPageCards } from "./social-card.ts"

type ServerEntry = typeof import("../src/entry-server")

const headSlot = "<!--page-head-->"
const rootSlot = '<div id="root"></div>'
const headEnd = "</head>"

function fill(shell: string, slot: string, content: string) {
  const parts = shell.split(slot)
  if (parts.length !== 2) throw new Error(`index.html needs one ${slot}`)
  return parts.join(content)
}

async function earlyScript(root: string, appearance: string) {
  const result = await build({
    configFile: false,
    root,
    logLevel: "error",
    resolve: { alias: aliases },
    build: { write: false, lib: { entry: "src/entry-early.ts", formats: ["iife"], name: "earlyAppearance" } },
  })
  const [bundle] = Array.isArray(result) ? result : []
  const code = bundle?.output[0].code
  const inline = `${appearance};
${code?.trim() ?? ""}`
  if (!code || inline.includes("</script")) throw new Error("The early appearance script can't be inlined")
  return `<script>${inline}</script>`
}

// Perf: every page shows both families above the fold; their Latin files keep the fallback off the first paint.
function fontPreloads(outDir: string) {
  const fonts = readdirSync(join(outDir, "assets")).filter((file) =>
    /^geist(-mono)?-latin-wght-normal-.+\.woff2$/.test(file),
  )
  if (fonts.length !== 2) throw new Error(`Expected Geist's two Latin files, found ${fonts.join(", ") || "none"}`)
  return fonts.map((file) => `<link rel="preload" href="/assets/${file}" as="font" type="font/woff2" crossorigin>`)
}

// Perf: Chrome may paint a page it has half parsed, and an example centred in its frame moves as the rest of it arrives.
// The heading after the example is what it waits for, since an element counts as parsed from its opening tag.
const exampleParsed = '<link rel="expect" href="#installation" blocking="render">'

async function prerenderSite(root: string, outDir: string, serverDir: string) {
  const entry: ServerEntry = await import(pathToFileURL(join(serverDir, "entry-server.js")).href)
  const shell = readFileSync(join(outDir, "index.html"), "utf8")
  const manifest = readManifest(outDir)
  const early = await earlyScript(root, entry.appearanceHead())
  const fonts = fontPreloads(outDir)
  const write = (path: string, content: string) => {
    const file = join(outDir, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content)
  }

  const failures: string[] = []
  const markdown: { route: string; markdown: string }[] = []
  const page = async (route: string) => {
    const { html, errors } = await entry.renderPage(route)
    const text = await entry.pageMarkdown(route, html)
    if (text !== undefined) {
      write(entry.markdownPath(route), text.page)
      markdown.push({ route, markdown: text.summary })
    }
    for (const error of errors) {
      failures.push(`${route}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
    }
    const { scripts, styles } = routeAssets(manifest, route)
    const expected = html.includes('data-slot="preview"') ? [exampleParsed] : []
    const head = [...expected, ...fonts, entry.headHtml(route)].join("\n    ")
    const assets = [
      ...styles.map((href) => `<link rel="stylesheet" crossorigin href="${href}">`),
      ...scripts.map((href) => `<link rel="modulepreload" crossorigin href="${href}">`),
      early,
    ].join("\n    ")
    const filled = fill(fill(shell, headSlot, head), headEnd, `${assets}\n  ${headEnd}`)
    return fill(filled, rootSlot, `<div id="root" data-route="${route}">${html}</div>`)
  }

  // Spec: the route being rendered is module state, so pages render one at a time.
  // oxlint-disable-next-line no-await-in-loop -- sequential on purpose
  for (const { path } of entry.routes) write(join(path, "index.html"), await page(path))
  write("404.html", await page(entry.notFound.path))
  for (const [name, content] of Object.entries(entry.siteFiles(lastModified(entry.routes)))) write(name, content)
  await drawPageCards(
    entry.routes.flatMap(({ path, description, card, canonical }) =>
      card && canonical === undefined
        ? [
            {
              ...card,
              description,
              address: entry.absoluteUrl(path).replace("https://", ""),
              file: join(outDir, entry.socialCardPath(path)),
            },
          ]
        : [],
    ),
  )
  for (const [name, content] of Object.entries(entry.llmsFiles(markdown))) write(name, content)
  if (failures.length > 0) throw new Error(`Prerendering failed:\n${failures.join("\n")}`)
}

// Spec: shadcn's registry index resolves `@eskais/<name>` to `/r/<name>.json` on this site, which deploys only on a
// release, so the path always serves the latest one.
function publishRegistry(root: string, outDir: string) {
  const registry = join(root, "../../public/r")
  if (!existsSync(join(registry, "registry.json")))
    throw new Error("public/r/registry.json is missing; run registry:build")
  cpSync(registry, join(outDir, "r"), { recursive: true })
}

/** Builds the browser's code and the server's, then writes every route's page from both. */
async function buildApp(builder: ViteBuilder) {
  const { client, ssr } = builder.environments
  if (!client || !ssr) throw new Error("The site builds with the client and ssr environments")
  // Spec: dates in the prerendered pages can't depend on the machine that builds them.
  process.env.TZ = "UTC"
  await builder.build(client)
  await builder.build(ssr)
  const { root } = builder.config
  const serverDir = join(root, ssr.config.build.outDir)
  const outDir = join(root, client.config.build.outDir)
  await prerenderSite(root, outDir, serverDir)
  publishRegistry(root, outDir)
  rmSync(serverDir, { recursive: true })
}

export { buildApp }
