import { Link } from "@/components/ui/link"

import { catalogCounts, catalogSummary } from "../content/catalog-counts"
import { categories, slug } from "../content/categories"
import { metaDescriptions } from "../content/meta-descriptions"
import { findItem } from "../registry"
import { componentPath } from "../paths"
import { linkTo } from "../router"
import { DocTitle, H2 } from "./prose"

function ComponentsIndex() {
  return (
    <>
      <DocTitle
        eyebrow="Components"
        title="Every component"
        description={`${String(catalogCounts.total)} registry items: ${catalogSummary}. Components and blocks are built from UI SDK parts or primitives an agent can read, styled with the theme's tokens; modules are the code they share. Each installs as source with shadcn. Themes, fonts, skills and lint rules are in the guides.`}
      />
      <nav aria-label="Component categories" className="flex flex-wrap gap-items">
        {categories.map((category) => (
          <Link
            key={category.name}
            href={`#${slug(category.name)}`}
            variant="plain"
            className="inline-flex min-h-6 items-center gap-inline rounded-control border bg-card px-inset-chip py-inset-chip text-body-sm hover:border-input-strong hover:underline"
          >
            {category.name}
            <span className="text-muted-foreground tabular-nums">{category.items.length}</span>
          </Link>
        ))}
      </nav>
      {categories.map((category) => (
        <section key={category.name} aria-labelledby={slug(category.name)} className="flex flex-col gap-items">
          <H2 id={slug(category.name)}>{category.name}</H2>
          <ul className="grid grid-cols-3 gap-items narrow:grid-cols-1 max-lg:grid-cols-2">
            {category.items.map((name) => {
              const item = findItem(name)
              return (
                <li key={name} className="flex">
                  <Link
                    {...linkTo(componentPath(name))}
                    variant="plain"
                    className="flex w-full flex-col gap-inline rounded-surface border bg-card px-inset-item py-inset-item outline-none transition-colors duration-micro ease-standard hover:border-input-strong hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="text-title-sm">{item?.title ?? name}</span>
                    <span className="line-clamp-3 text-body-sm text-muted-foreground">
                      {metaDescriptions[name] ?? item?.description}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </>
  )
}

export { ComponentsIndex }
