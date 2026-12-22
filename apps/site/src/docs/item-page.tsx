import { createElement, Suspense, use, useRef, type RefObject } from "react"

import { Code, CodeBlock } from "@/components/ui/code-block"
import { CodeTabs } from "@/components/ui/code-tabs"
import { Link } from "@/components/ui/link"
import { MarkdownView } from "@/components/ui/markdown-view"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs"

import { categoryOf } from "../content/categories"
import { clientOnlyExamples } from "../content/client-only"
import { itemNotes } from "../content/items"
import { alwaysInstalled, themeRole } from "../content/theme-items"
import { usePackageManager } from "../hooks/use-package-manager"
import { shadcnAdd, shadcnAddWithRegistry, type PackageManagerName } from "../package-manager"
import { adaptersOf, findItem, type RegistryItem } from "../registry"
import { pageOfItem } from "../pages"
import { componentPath } from "../paths"
import { linkTo } from "../router"
import { AgentPanel } from "./agent-panel"
import { ClientOnly } from "./client-only"
import { ApiSection, importSnippet } from "./api-section"
import { InstallTabs } from "./install-tabs"
import { loadDetails, loadExample } from "./docs-modules"
import { exampleSourceFiles } from "./example-sources"
import type { ItemDetails } from "./item-details"
import { DocTitle, H2, H3, P, Ul } from "./prose"

const noDetails: ItemDetails = { dependencies: [], registryDependencies: [], modules: [] }

function useDetails(name: string) {
  const loading = loadDetails(name)
  return loading ? use(loading) : noDetails
}

function Example({ name }: { name: string }) {
  const module = loadExample(name)
  if (!module) return null
  const example = createElement(use(module).default)
  const reserved = clientOnlyExamples[name]
  return reserved ? <ClientOnly {...reserved}>{example}</ClientOnly> : example
}

function ExampleSource({ name }: { name: string }) {
  const promise = exampleSourceFiles(name)
  if (!promise) return null
  const files = use(promise)
  const [single] = files
  if (files.length === 1 && single)
    return <CodeBlock code={single.code} language="tsx" title={single.title} maxHeight="28rem" />
  return <CodeTabs aria-label="Example files" files={files} maxHeight="28rem" />
}

const installCommand = (names: readonly string[], manager: PackageManagerName) =>
  shadcnAdd(manager, names.map((name) => `@eskais/${name}`).join(" "))

function Preview({ item, preview }: { item: RegistryItem; preview: RefObject<HTMLDivElement | null> }) {
  return (
    <Tabs defaultValue="preview" className="flex flex-col gap-items">
      <h2 id="example" data-toc="2" className="sr-only">
        Example
      </h2>
      <TabsList aria-label={`${item.title} example`} className="w-fit">
        <TabsIndicator />
        <TabsTab value="preview">Preview</TabsTab>
        <TabsTab value="code">Code</TabsTab>
      </TabsList>
      <TabsPanel value="preview" keepMounted>
        <div ref={preview} data-slot="preview" className="relative rounded-surface border bg-card">
          <div className="pointer-events-none absolute inset-0 bg-grid-lines opacity-60" aria-hidden="true" />
          <ScrollArea>
            <ScrollAreaViewport className="flex min-h-64 items-center justify-center px-section py-section narrow:px-group">
              <div className="flex w-full min-w-0 justify-center">
                <Suspense
                  fallback={
                    <span data-site-pending="">
                      <Spinner label="Loading example" />
                    </span>
                  }
                >
                  <Example name={item.name} />
                </Suspense>
              </div>
            </ScrollAreaViewport>
            <ScrollAreaScrollbar orientation="horizontal" data-agent-hidden="" className="z-sticky" />
          </ScrollArea>
        </div>
      </TabsPanel>
      <TabsPanel value="code" keepMounted>
        <Suspense fallback={<Skeleton data-site-pending="" className="h-40 w-full" />}>
          <ExampleSource name={item.name} />
        </Suspense>
      </TabsPanel>
    </Tabs>
  )
}

function Usage({ modules, item }: Pick<ItemDetails, "modules"> & { item: string }) {
  const snippet = importSnippet(modules, item)
  return snippet ? <CodeBlock code={snippet} language="tsx" title="Import" /> : null
}

function Dependencies({ details }: { details: ItemDetails }) {
  const packages = details.install?.packages ?? details.dependencies
  const themes = details.install?.themes ?? []
  const registryDependencies = details.registryDependencies
    .map((dependency) => dependency.replace("@eskais/", ""))
    .filter((name) => !alwaysInstalled.has(name) && !themes.includes(name))
  if (packages.length === 0 && registryDependencies.length === 0 && themes.length === 0) return null
  return (
    <div className="flex flex-col gap-items text-body-sm">
      {details.install && details.install.items > 1 && (
        <p className="text-muted-foreground">
          Installs {details.install.items} items and {details.install.files} files in all, counting every item it brings
          along, among them the theme and utils.
        </p>
      )}
      {registryDependencies.length > 0 && (
        <div className="flex flex-wrap items-center gap-inline">
          <span className="text-muted-foreground">Brings along</span>
          {registryDependencies.map((name) => {
            const page = pageOfItem(name)
            return page ? (
              <Link
                key={name}
                {...linkTo(page.route)}
                className="inline-flex min-h-6 items-center px-inline font-mono text-caption"
              >
                {name}
              </Link>
            ) : (
              <Code key={name} className="text-caption">
                {name}
              </Code>
            )
          })}
        </div>
      )}
      {themes.length > 0 && (
        <div className="flex flex-col gap-inline">
          <span className="text-muted-foreground">Adds CSS to your stylesheet, merged in by shadcn</span>
          <ul className="flex flex-col gap-inline">
            {themes.map((name) => (
              <li key={name}>
                <Code className="text-caption">{name}</Code>{" "}
                <span className="text-muted-foreground">{themeRole(name)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {packages.length > 0 && (
        <div className="flex flex-wrap items-center gap-inline">
          <span className="text-muted-foreground">npm packages, with those of the items it brings</span>
          {packages.map((name) => (
            <Code key={name} className="text-caption">
              {name}
            </Code>
          ))}
        </div>
      )}
    </div>
  )
}

function ExampleNeeds({ items, packages }: { items: readonly string[]; packages: readonly string[] }) {
  const manager = usePackageManager()
  if (items.length === 0 && packages.length === 0) return null
  return (
    <>
      {items.length > 0 && (
        <>
          <P>The example also uses {items.join(", ")}, which this item doesn&apos;t bring:</P>
          <CodeBlock code={installCommand(items, manager)} language="bash" title="For the example" />
        </>
      )}
      {packages.length > 0 && (
        <P>
          It also imports{" "}
          {packages.map((name, index) => (
            <span key={name}>
              {index > 0 && ", "}
              <Code>{name}</Code>
            </span>
          ))}
          , which you install yourself.
        </P>
      )}
    </>
  )
}

function AdapterDocs({ name }: { name: string }) {
  const { docs } = useDetails(name)
  return docs ? <MarkdownView markdown={docs} className="max-w-prose" /> : null
}

function Adapters({ item }: { item: RegistryItem }) {
  const adapters = adaptersOf(item.name)
  const manager = usePackageManager()
  if (adapters.length === 0) return null
  return (
    <section className="flex flex-col gap-items" aria-labelledby="adapters">
      <H2 id="adapters">Adapters</H2>
      <P>Each adapter is an item of its own that brings {item.name} along. Install only the ones your backend needs.</P>
      <ul className="flex flex-col gap-group">
        {adapters.map((adapter) => (
          <li key={adapter.name} className="flex flex-col gap-items">
            <H3 id={adapter.name}>{adapter.title ?? adapter.name}</H3>
            {adapter.description && <MarkdownView markdown={adapter.description} className="max-w-prose" />}
            <CodeBlock code={installCommand([adapter.name], manager)} language="bash" title={adapter.name} />
            <AdapterDocs name={adapter.name} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function PrimitiveActions({ actions }: { actions: NonNullable<ItemDetails["agentActions"]> }) {
  if (actions.length === 0) return null
  return (
    <Ul>
      {actions.map(({ primitive, actions: names }) => (
        <li key={primitive}>
          <Code>{primitive}</Code>: {names.join(", ")}
        </li>
      ))}
    </Ul>
  )
}

function InspiredBy({ handle, href }: { handle: string; href: string }) {
  return (
    <p className="text-caption text-muted-foreground">
      Inspired by{" "}
      <Link href={href} external newTab fast={false}>
        {handle}
      </Link>
    </p>
  )
}

function ItemPage({ item }: { item: RegistryItem }) {
  return (
    <>
      <DocTitle eyebrow={categoryOf(item.name)} title={item.title ?? item.name} description={item.description} />
      <Suspense fallback={<ItemBodyPending />}>
        <ItemBody item={item} />
      </Suspense>
    </>
  )
}

function ItemBodyPending() {
  return (
    <div data-site-pending="" className="flex min-h-dvh flex-col">
      <div className="flex min-h-64 items-center justify-center rounded-surface border bg-card">
        <Spinner label="Loading example" />
      </div>
    </div>
  )
}

function ItemBody({ item }: { item: RegistryItem }) {
  const example = loadExample(item.name)
  if (example) use(example)
  const details = useDetails(item.name)
  const notes = itemNotes[item.name]
  const related = notes?.related ?? []
  const preview = useRef<HTMLDivElement>(null)
  return (
    <>
      <Preview item={item} preview={preview} />
      {notes?.inspiredBy && <InspiredBy {...notes.inspiredBy} />}

      <section className="flex flex-col gap-items" aria-labelledby="installation">
        <H2 id="installation">Installation</H2>
        <InstallTabs wrap command={(manager) => shadcnAddWithRegistry(manager.name, `@eskais/${item.name}`)} />
        <Dependencies details={details} />
        <ExampleNeeds
          items={[...new Set([...(notes?.exampleAdapters ?? []), ...(details.exampleNeeds?.items ?? [])])]}
          packages={details.exampleNeeds?.packages ?? []}
        />
      </section>

      <Adapters item={item} />

      <section className="flex flex-col gap-items" aria-labelledby="usage">
        <H2 id="usage">Usage</H2>
        <Usage modules={details.modules} item={item.name} />
        {notes?.usage && <P>{notes.usage}</P>}
        {details.docs && <MarkdownView markdown={details.docs} className="max-w-prose" />}
      </section>

      <section className="flex flex-col gap-items" aria-labelledby="api">
        <H2 id="api">API reference</H2>
        <ApiSection modules={details.modules} />
      </section>

      {notes?.a11y && notes.a11y.length > 0 && (
        <section className="flex flex-col gap-items" aria-labelledby="accessibility">
          <H2 id="accessibility">Accessibility</H2>
          <Ul>
            {notes.a11y.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </Ul>
        </section>
      )}

      <section className="flex flex-col gap-items" aria-labelledby="agents">
        <H2 id="agents">Agent actions</H2>
        {notes?.agent && <P>{notes.agent}</P>}
        <PrimitiveActions actions={details.agentActions ?? []} />
        <AgentPanel preview={preview} />
      </section>

      {related.length > 0 && (
        <section className="flex flex-col gap-items" aria-labelledby="related">
          <H2 id="related">Related</H2>
          <ul className="flex flex-wrap gap-inline">
            {related.map((name) => (
              <li key={name}>
                <Link
                  {...linkTo(componentPath(name))}
                  variant="nav"
                  className="inline-flex rounded-control border px-inset-chip py-inset-chip text-xs font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
                >
                  {findItem(name)?.title ?? name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

export { ItemPage }
