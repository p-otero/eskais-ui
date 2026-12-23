import { use, useState } from "react"

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandHostContext,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"

import { docPages, docSections, findPage, type DocPage } from "./pages"
import { hrefFor, navigate } from "./router"
import { pageScore, rankPages } from "./search-rank"

function PageCommand({ page, section, onFollow }: { page: DocPage; section?: string; onFollow: () => void }) {
  return (
    <CommandItem
      value={page.route}
      label={page.title}
      keywords={page.keywords}
      href={hrefFor(page.route)}
      onFollow={() => {
        onFollow()
        navigate(page.route)
      }}
    >
      {page.title}
      {section && (
        <span className="ms-auto text-caption text-muted-foreground in-data-highlighted:text-current">{section}</span>
      )}
    </CommandItem>
  )
}

const scoreOf = (item: { value: string }, query: string) => {
  const page = findPage(item.value)
  return page ? pageScore(page, query) : 0
}

function SearchResults({ onFollow }: { onFollow: () => void }) {
  const open = use(CommandHostContext)?.open ?? false
  const [query, setQuery] = useState("")
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setQuery("")
  }
  const ranked = query.trim() ? rankPages(docPages, query) : undefined
  return (
    <Command filter={scoreOf} onQueryChange={setQuery}>
      <CommandInput aria-label="Search pages" placeholder="Search components and guides" />
      <CommandEmpty className="text-balance">
        No pages match. Try a component's name or what it does, like “kanban” or “virtualized”.
      </CommandEmpty>
      <CommandList className="max-h-96">
        {ranked
          ? ranked.map((page) => (
              <PageCommand key={page.route} page={page} section={page.section} onFollow={onFollow} />
            ))
          : docSections.map((section) => (
              <CommandGroup key={section.name}>
                <CommandGroupLabel>{section.name}</CommandGroupLabel>
                {section.pages.map((page) => (
                  <PageCommand key={page.route} page={page} onFollow={onFollow} />
                ))}
              </CommandGroup>
            ))}
      </CommandList>
    </Command>
  )
}

export { SearchResults }
